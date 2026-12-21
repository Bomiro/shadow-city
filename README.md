# مدينة الظل — Shadow City
Open-world browser game (GTA-like mechanics, original everything), Arabic/Darija story,
public server-browser online (anyone creates a room, it appears to all users, NO invite code).

- Client: `index.html` + `src/main.js` (Three.js), build `npm run build` -> `dist/`
- Server: `server/` Node + ws (room registry + relay), see server/README.md
- Models: CC0 ready-made, see CREDITS.md
- Live client: https://shadow-city-six.vercel.app/
- Online transport (shipped): MQTT-over-WSS public broker (EMQX/HiveMQ/Eclipse failover),
  retained-message room registry + presence/last-will. Free WS-server tiers were blocked
  (Koyeb 512MB quota full on all 5 accounts; Render requires a card). The Node WS server
  in server/ is ready to self-host; point localStorage sc_server at it to use it instead.

## Round 2 (2026-12-21, from his Poco screenshots: FPS 29-30 + look/HUD verdict)
- Perf: auto DPR cap 1.5 with fast dynamic scale (floor .45), 1024 auto shadows
  updated every 30 frames, minimap ~12fps, cached HUD DOM writes, skinned-mixer
  distance throttling, far car/ped culling, no lobby rendering work.
- Character: outfit tint only on top, dark pants, white shoes, slimmer scale,
  gun attached to RightHand bone, fighting-stance aim anim.
- Cars: palette-atlas paint tint (real colours), true metre proportions per
  type, headlights/taillights, police/ambulance stripe+lightbar, taxi sign.
  New CC0 bus + ambulance and CC-BY motorcycle models (see CREDITS.md).
- Camera collision pull-in (never a building slab over the view).
- HUD: stats pill clear of top buttons, sprint in right thumb arc, smaller
  readable minimap, objective clear of joystick in landscape, labelled
  health/armor bars, magazine/reserve ammo, fullscreen button + rotate hint.
- Driving by BUTTONS (his order): joystick hidden in car, steer ◀▶ bottom-left,
  gas/brake pedals bottom-right, handbrake/horn/headlights, multi-touch.
- Interiors: safehouse (sleep/wardrobe/save), weapon shop (buy menu), garage
  (drive in, respray/repair/recolour) with enter/exit prompt.
- Story chapter 2: 4 missions with cutscene camera during dialogue.
- Online polish: PvP hitmarker + kill credit/money, race-mode rooms auto-start
  the race and broadcast checkpoint progress, emote wheel (dance/wave/cheer/sit).
