# مدينة الظل — Shadow City server

Real Node WebSocket game server for the open-world browser game
«مدينة الظل — Shadow City». Online play uses a **public server browser**:
anyone creates a room, it appears live in **every** connected client's room
list, and anyone can join it — **no invite code**. (PeerJS was dropped after
it failed on phones behind CGNAT; this is a real server instead.)

- Plain Node, single dependency: [`ws`](https://www.npmjs.com/package/ws)
- HTTP + WebSocket on the same port: `process.env.PORT || 3000`
- Rooms live in memory only (a restart clears them — fine for free tier)

## Run locally

```bash
cd server
npm install
npm start          # listens on $PORT or 3000
node test.mjs      # end-to-end self-test (boots its own server on a test port)
```

## Deploy on Render (free tier)

1. Push this `server/` folder to a Git repo (or set it as the service's
   **Root Directory** if the repo contains the whole game).
2. Render dashboard → **New → Web Service** → connect the repo.
3. Settings:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. No environment variables needed — Render injects `PORT` automatically and
   the server reads it. (Optionally set `PORT` yourself; it is honoured.)
5. The client connects to `wss://<your-service>.onrender.com` (WebSocket
   upgrade happens on the same URL/port as HTTP).

Note: Render free services sleep after inactivity, so the first connection
after a quiet period can take ~30–60 s to wake. `GET /health` is a good
wake-up / uptime-check URL.

## HTTP endpoints

All JSON endpoints send `Access-Control-Allow-Origin: *` and answer
`OPTIONS` preflights.

| Route       | Response |
|-------------|----------|
| `GET /health` | `{ ok: true, rooms: N, players: N, uptimeSec: N }` |
| `GET /rooms`  | `{ rooms: [ <public room>, … ] }` |
| `GET /`       | Small Arabic RTL status page showing room/player counts |

Public room object:

```json
{ "id": "k3x9ab2q", "name": "غرفة الاختبار", "host": "أمين",
  "max": 8, "mode": "free", "count": 1, "created": 1766350000000 }
```

`mode` is one of `free` | `story` | `race`; `max` is clamped to 2–16.

## WebSocket protocol

JSON text frames. Connect to `ws://host:port/` (or `wss://…` on Render).

### Client → Server

| Message | Meaning |
|---------|---------|
| `{t:'hello', name, color}` | Identify; server replies `welcome` |
| `{t:'list'}` | Ask for the room list; server replies `rooms` |
| `{t:'create', name, max, mode, player:{name,color}}` | Create a public room and join it |
| `{t:'join', roomId, player:{name,color}}` | Join a room by id (no code) |
| `{t:'leave'}` | Leave current room, back to lobby |
| `{t:'state', x,y,z,ry, anim, veh, hp}` | Player state; `veh` is `null` or `{id,type,x,y,z,ry,sp}` |
| `{t:'chat', msg}` | Room chat |
| `{t:'emote', e}` | Emote |
| `{t:'shot', x,y,z,dx,dy,dz,w}` | Shot fired (origin + direction + weapon) |
| `{t:'hit', target, dmg, w}` | Report a hit on player `target` |
| `{t:'ping', ts}` | Latency ping; server replies `pong` with same `ts` |

### Server → Client

| Message | Meaning |
|---------|---------|
| `{t:'welcome', id, rooms}` | Reply to `hello`: your id + public rooms |
| `{t:'rooms', rooms}` | Room list — reply to `list`, **and broadcast to ALL clients whenever the room list/count changes** (this is what makes new rooms appear live in everyone's browser) |
| `{t:'joined', room, you, players:[{id,name,color}], spawn:{x,z}}` | Reply to `create`/`join`; `players` includes everyone incl. you; `spawn` is your start point (spread on a circle around 0,0) |
| `{t:'left', rooms}` | Reply to `leave` |
| `{t:'error', msg}` | e.g. room full / room gone (Arabic message) |
| `{t:'pjoin', player:{id,name,color}}` | Someone joined your room |
| `{t:'pleave', id, name}` | Someone left / disconnected |
| `{t:'pstate', id, x,y,z,ry,anim,veh,hp}` | Another player's state (relayed) |
| `{t:'chat', id, name, msg, ts}` | Room chat, sent to everyone incl. sender |
| `{t:'emote', id, e}` | Another player's emote |
| `{t:'shot', id, x,y,z,dx,dy,dz,w}` | Another player's shot |
| `{t:'hit', from, name, dmg, w}` | You were hit (sent only to the target) |
| `{t:'pong', ts}` | Reply to `ping` |

### Rules / limits

- Names: trimmed, max 24 chars, `<>` stripped. Room names max 40.
  Chat max 200 chars.
- Chat rate limit: 5 messages / 2 s per client (excess dropped).
- State rate limit: 30 / s per client (excess dropped).
- Anti-teleport sanity: a state jump of > 120 units within < 1 s of the last
  accepted state is ignored. The first state after joining, and any state
  after a > 3 s gap, is always accepted.
- Empty rooms are deleted immediately and the change is broadcast.
- Host = room creator; if the host leaves, host passes to the next player
  (public room object updates accordingly).
- Heartbeat: server pings every 30 s and terminates dead sockets.
- Caps: 200 rooms, 1000 clients. Malformed JSON is ignored safely.
