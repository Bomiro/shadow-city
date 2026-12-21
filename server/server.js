'use strict';
/**
 * Shadow City — «مدينة الظل» WebSocket game server.
 *
 * Public server browser: anyone can create a room and it appears live in
 * every connected client's room list. No invite codes.
 *
 * Plain Node + `ws` only. HTTP and WebSocket share one port
 * (process.env.PORT || 3000), which is what Render's free tier expects.
 */
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const MAX_ROOMS = 200;
const MAX_CLIENTS = 1000;
const MODES = new Set(['free', 'story', 'race']);
const STARTED_AT = Date.now();

/** roomId -> room. Room.players is a Map<playerId, player> (insertion order
 *  matters: the first remaining player inherits host). */
const rooms = new Map();
/** All connected sockets; each socket carries its meta on `ws.meta`. */
const clients = new Set();

// ---------------------------------------------------------------- helpers

function shortId() {
  // Short random id, e.g. "k3x9ab2q". Collision-checked by callers where needed.
  return Math.random().toString(36).slice(2, 10);
}

function uniqueId(taken) {
  let id = shortId();
  while (taken.has(id)) id = shortId();
  return id;
}

/** Trim, strip angle brackets, cap length. Non-strings become ''. */
function sanitize(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function sanitizeName(value) {
  return sanitize(value, 24) || 'لاعب';
}

function sanitizeColor(value) {
  const c = sanitize(value, 32).replace(/["'\\]/g, '');
  return c || '#ffcc00';
}

function clampMax(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return 8;
  return Math.min(16, Math.max(2, n));
}

/** Finite number or fallback. */
function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(obj)); } catch { /* socket dying; close handler cleans up */ }
  }
}

function publicRoom(room) {
  return {
    id: room.id,
    name: room.name,
    host: room.host,
    max: room.max,
    mode: room.mode,
    count: room.players.size,
    created: room.created,
  };
}

function publicRooms() {
  return [...rooms.values()].map(publicRoom);
}

function totalPlayers() {
  let n = 0;
  for (const room of rooms.values()) n += room.players.size;
  return n;
}

/** Push the room list to EVERY client (lobby + in-room) so new rooms and
 *  count changes appear live in everyone's server browser. */
function broadcastRooms() {
  const msg = JSON.stringify({ t: 'rooms', rooms: publicRooms() });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(msg); } catch { /* ignore */ }
    }
  }
}

function broadcastToRoom(room, obj, exceptId = null) {
  const msg = JSON.stringify(obj);
  for (const player of room.players.values()) {
    if (player.id === exceptId) continue;
    if (player.ws.readyState === WebSocket.OPEN) {
      try { player.ws.send(msg); } catch { /* ignore */ }
    }
  }
}

/** Spawn points spread on a circle around (0,0) so players don't stack. */
function spawnForIndex(index) {
  const angle = index * (Math.PI / 4); // 8 slots per ring
  const radius = index < 8 ? 6 : 12;
  return {
    x: Math.round(Math.cos(angle) * radius * 100) / 100,
    z: Math.round(Math.sin(angle) * radius * 100) / 100,
  };
}

/** Sliding-window rate limit: true if the event is allowed. */
function allowEvent(timestamps, limit, windowMs, now) {
  while (timestamps.length && now - timestamps[0] >= windowMs) timestamps.shift();
  if (timestamps.length >= limit) return false;
  timestamps.push(now);
  return true;
}

// ------------------------------------------------------------- room logic

/**
 * Remove a client from its current room (if any): notify the others,
 * transfer host, delete the room if empty, broadcast the new room list.
 * Returns true if the client was in a room.
 */
function leaveRoom(ws) {
  const meta = ws.meta;
  if (!meta.roomId) return false;
  const room = rooms.get(meta.roomId);
  meta.roomId = null;
  if (!room) return false;

  room.players.delete(meta.id);
  broadcastToRoom(room, { t: 'pleave', id: meta.id, name: meta.name });

  if (room.players.size === 0) {
    rooms.delete(room.id);
  } else if (room.hostId === meta.id) {
    // Host passes to the next (oldest remaining) player.
    const next = room.players.values().next().value;
    room.hostId = next.id;
    room.host = next.name;
  }
  broadcastRooms();
  return true;
}

/** Put a client into a room and send it the `joined` payload. */
function enterRoom(ws, room) {
  const meta = ws.meta;
  const index = room.players.size; // spawn slot = join order
  const player = { id: meta.id, name: meta.name, color: meta.color, ws };
  room.players.set(meta.id, player);
  meta.roomId = room.id;
  meta.lastState = null; // first state after join is always accepted
  meta.lastStateAt = 0;

  send(ws, {
    t: 'joined',
    room: publicRoom(room),
    you: meta.id,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color })),
    spawn: spawnForIndex(index),
  });
  broadcastToRoom(room, { t: 'pjoin', player: { id: meta.id, name: meta.name, color: meta.color } }, meta.id);
  broadcastRooms();
}

function applyPlayerIdentity(ws, player) {
  if (player && typeof player === 'object') {
    ws.meta.name = sanitizeName(player.name);
    ws.meta.color = sanitizeColor(player.color);
  }
}

// ------------------------------------------------------------------- HTTP

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function statusPage() {
  const roomCount = rooms.size;
  const playerCount = totalPlayers();
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>مدينة الظل — خادم اللعب</title>
<style>
  body { font-family: system-ui, sans-serif; background: #10131c; color: #eef1f8;
         display: grid; place-items: center; min-height: 100vh; margin: 0; }
  .card { text-align: center; padding: 2rem 3rem; background: #1a1f2e;
          border: 1px solid #2b3350; border-radius: 16px; }
  h1 { margin: 0 0 .5rem; font-size: 1.8rem; }
  p { margin: .35rem 0; color: #aab4cc; }
  .num { color: #ffcc00; font-weight: 700; }
</style>
</head>
<body>
  <div class="card">
    <h1>🌆 مدينة الظل</h1>
    <p>الخادم يعمل ✅</p>
    <p>الغرف المفتوحة الآن: <span class="num">${roomCount}</span></p>
    <p>اللاعبون داخل الغرف: <span class="num">${playerCount}</span></p>
  </div>
</body>
</html>`;
}

const httpServer = http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && path === '/health') {
    sendJson(res, 200, {
      ok: true,
      rooms: rooms.size,
      players: totalPlayers(),
      uptimeSec: Math.floor((Date.now() - STARTED_AT) / 1000),
    });
  } else if (req.method === 'GET' && path === '/rooms') {
    sendJson(res, 200, { rooms: publicRooms() });
  } else if (req.method === 'GET' && path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(statusPage());
  } else {
    sendJson(res, 404, { ok: false, error: 'not found' });
  }
});

// -------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ server: httpServer, maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  if (clients.size >= MAX_CLIENTS) {
    send(ws, { t: 'error', msg: 'الخادم ممتلئ، حاول بعد قليل' });
    ws.close(1013, 'server full');
    return;
  }

  ws.meta = {
    id: uniqueId(new Set([...clients].map((c) => c.meta.id))),
    name: 'لاعب',
    color: '#ffcc00',
    roomId: null,
    lastState: null,
    lastStateAt: 0,
    stateTimes: [],
    chatTimes: [],
  };
  ws.isAlive = true;
  clients.add(ws);

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return; // malformed JSON: ignore safely
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;

    const meta = ws.meta;
    const room = meta.roomId ? rooms.get(meta.roomId) : null;

    switch (msg.t) {
      case 'hello': {
        meta.name = sanitizeName(msg.name);
        meta.color = sanitizeColor(msg.color);
        send(ws, { t: 'welcome', id: meta.id, rooms: publicRooms() });
        break;
      }

      case 'list': {
        send(ws, { t: 'rooms', rooms: publicRooms() });
        break;
      }

      case 'create': {
        if (rooms.size >= MAX_ROOMS) {
          send(ws, { t: 'error', msg: 'وصل الخادم للحد الأقصى من الغرف' });
          break;
        }
        applyPlayerIdentity(ws, msg.player);
        leaveRoom(ws); // leaving a previous room first, if any
        const newRoom = {
          id: uniqueId(rooms),
          name: sanitize(msg.name, 40) || 'غرفة بدون اسم',
          host: meta.name,
          hostId: meta.id,
          max: clampMax(msg.max),
          mode: MODES.has(msg.mode) ? msg.mode : 'free',
          created: Date.now(),
          players: new Map(),
        };
        rooms.set(newRoom.id, newRoom);
        enterRoom(ws, newRoom);
        break;
      }

      case 'join': {
        const target = typeof msg.roomId === 'string' ? rooms.get(msg.roomId) : null;
        if (!target) {
          send(ws, { t: 'error', msg: 'هذه الغرفة لم تعد موجودة' });
          break;
        }
        if (meta.roomId === target.id) {
          send(ws, { t: 'error', msg: 'أنت داخل هذه الغرفة أصلاً' });
          break;
        }
        if (target.players.size >= target.max) {
          send(ws, { t: 'error', msg: 'الغرفة ممتلئة' });
          break;
        }
        applyPlayerIdentity(ws, msg.player);
        leaveRoom(ws);
        // Re-check after leaving: the target may have been our old room's
        // neighbour etc. It still exists unless it was deleted above, which
        // cannot happen since we were not in it.
        enterRoom(ws, target);
        break;
      }

      case 'leave': {
        leaveRoom(ws);
        send(ws, { t: 'left', rooms: publicRooms() });
        break;
      }

      case 'state': {
        if (!room) break;
        const now = Date.now();
        // Max 30 states/s per client; excess dropped.
        if (!allowEvent(meta.stateTimes, 30, 1000, now)) break;

        const state = {
          x: num(msg.x), y: num(msg.y), z: num(msg.z),
          ry: num(msg.ry),
          anim: sanitize(msg.anim, 24),
          hp: num(msg.hp, 100),
          veh: null,
        };
        if (msg.veh && typeof msg.veh === 'object') {
          state.veh = {
            id: sanitize(String(msg.veh.id ?? ''), 32),
            type: sanitize(msg.veh.type, 24),
            x: num(msg.veh.x), y: num(msg.veh.y), z: num(msg.veh.z),
            ry: num(msg.veh.ry), sp: num(msg.veh.sp),
          };
        }

        // Anti-teleport sanity: a jump of >120 units within <1s is ignored.
        // The first state after join, and any state after a >3s gap (in fact
        // after >=1s), is always accepted.
        if (meta.lastState && now - meta.lastStateAt < 1000) {
          const dx = state.x - meta.lastState.x;
          const dy = state.y - meta.lastState.y;
          const dz = state.z - meta.lastState.z;
          if (Math.sqrt(dx * dx + dy * dy + dz * dz) > 120) break;
        }
        meta.lastState = state;
        meta.lastStateAt = now;

        broadcastToRoom(room, { t: 'pstate', id: meta.id, ...state }, meta.id);
        break;
      }

      case 'chat': {
        if (!room) break;
        const text = sanitize(msg.msg, 200);
        if (!text) break;
        // Max 5 chat messages per 2s per client; excess dropped.
        if (!allowEvent(meta.chatTimes, 5, 2000, Date.now())) break;
        broadcastToRoom(room, {
          t: 'chat', id: meta.id, name: meta.name, msg: text, ts: Date.now(),
        });
        break;
      }

      case 'emote': {
        if (!room) break;
        broadcastToRoom(room, { t: 'emote', id: meta.id, e: sanitize(msg.e, 24) }, meta.id);
        break;
      }

      case 'shot': {
        if (!room) break;
        broadcastToRoom(room, {
          t: 'shot', id: meta.id,
          x: num(msg.x), y: num(msg.y), z: num(msg.z),
          dx: num(msg.dx), dy: num(msg.dy), dz: num(msg.dz),
          w: sanitize(msg.w, 24),
        }, meta.id);
        break;
      }

      case 'hit': {
        if (!room) break;
        const target = typeof msg.target === 'string' ? room.players.get(msg.target) : null;
        if (!target) break;
        send(target.ws, {
          t: 'hit', from: meta.id, name: meta.name,
          dmg: num(msg.dmg), w: sanitize(msg.w, 24),
        });
        break;
      }

      case 'died': {
        if (!room) break;
        broadcastToRoom(room, { t: 'died', id: meta.id, by: sanitize(msg.by, 40) }, meta.id);
        break;
      }

      case 'race': {
        if (!room) break;
        broadcastToRoom(room, {
          t: 'race', id: meta.id,
          idx: Math.max(0, Math.min(64, num(msg.idx) | 0)),
          done: !!msg.done, secs: Math.max(0, num(msg.secs) | 0),
        }, meta.id);
        break;
      }

      case 'ping': {
        send(ws, { t: 'pong', ts: msg.ts });
        break;
      }

      default:
        break; // unknown message type: ignore
    }
  });

  const cleanup = () => {
    if (!clients.has(ws)) return;
    leaveRoom(ws);
    clients.delete(ws);
  };
  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

// Heartbeat: ping every 30s, terminate sockets that missed the last pong.
const heartbeat = setInterval(() => {
  for (const ws of clients) {
    if (ws.isAlive === false) {
      ws.terminate(); // 'close' handler runs cleanup
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* close handler will clean up */ }
  }
}, 30000);
heartbeat.unref();

httpServer.listen(PORT, () => {
  console.log(`Shadow City server listening on port ${PORT}`);
});
