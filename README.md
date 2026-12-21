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
