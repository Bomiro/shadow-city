# Credits & Licences — مدينة الظل / Shadow City

## Ready-made 3D models used
### Characters (realistic, rigged + animated: Idle/Walk/Run/Cheer/Death)
- `models/human-man.glb` — "The MMA Fighter" preset, generated with **Ara 3D Gen**
  (https://ara3dgen.com, code MIT) from **MakeHuman CC0 1.0** base data.
  Original 2.03 MB → shipped 1.38 MB (Meshopt + WebP textures 512px).
- `models/human-woman.glb` — "Athletic woman" preset, same source/licence.
  Original 1.51 MB → shipped 0.99 MB.
- CC0 = public domain, commercial use allowed, no attribution required (credited anyway).
- Outfit colours are tinted in code per player/pedestrian. Procedural fallback
  characters remain in code if a model fails to load.

### Vehicles (Quaternius, CC0 1.0, via Poly Pizza)
- `models/car-sedan.glb` — Quaternius car, https://poly.pizza/m/1mkmFkAz5v — 175 KB → 43 KB
- `models/car-police.glb` — "Police Car" by Quaternius, https://poly.pizza/m/BwwnUrWGmV — 181 KB → 43 KB
- `models/car-pickup.glb` — "Pickup Truck" by Quaternius, https://poly.pizza/m/qn4grQgHm8 — 273 KB → 55 KB
- `models/car-truck.glb` — "Truck" by Quaternius, https://poly.pizza/m/cXw6oiFtZ8 — 327 KB → 63 KB
- Licence verified CC0 on each Poly Pizza page (2026-12-21). Paint tinted in code
  (sedan body reused for taxi/sport with colours). Motorcycle stays procedural
  (no suitable realistic CC0 bike found in time) — noted honestly.

### City / buildings / props
- Procedural (instanced buildings with painted window texture, port containers,
  crane, lighthouse, trees, streetlights) — no suitable realistic CC0 city pack
  fit the performance budget for Round 1; Kenney City Kit is stylised low-poly
  and its direct download was not reachable. Revisit in Round 2.

## Engine / libraries
- Three.js (MIT), ws (MIT), esbuild (MIT), glTF-Transform (MIT) for compression.

## Originality
Original game, story, city, names and mechanics inspired by open-world genre
conventions. No Rockstar/GTA assets, names, logos or ripped content.
