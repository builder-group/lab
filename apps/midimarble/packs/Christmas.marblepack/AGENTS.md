# Christmas Pack

Skins and Decor for a festive film; it has no theme of its own and dresses Studio's render, as the Christmas example does.

- **Mood:** bright, warm, cozy; a pale wall with the light pooled around the view.
- **Palette:** a pale gray wall, wrapped Gift platforms, Candy rails, green or red glass marbles, gold and red ornaments.
- **Skins:** Gift (`platform:gift`, Press on a hit, with its own Ribbon Color), Candy Rail (`rail:candy`), Green Glass (`marble:glass-green`); Glass (`marble:glass`) with `colorSource: 'marble'` for red marbles.
- **Decor:** Red Bauble, Gold Bauble, Gold Snowflake, Fairy Light, Gift Box and Star (`decor:bauble-red` …), best as one Scatter at the frame's sides, with Particles as snow.
- **One call for the look:** `{ type: 'applyTheme', theme: 'studio' }`, then `{ type: 'updateFilm', film: { theme: { parts: { platform: { skin: 'platform:gift' }, rail: { skin: 'rail:candy' }, marble: { skin: 'marble:glass', colorSource: 'marble' } } }, wall: { color: '#d6d8d6', backgroundColor: '#c8cdd2', kind: 'plain' }, lights: { key: { color: '#fff8f0', strength: 3, softness: 0.55, pool: 1 } }, image: { exposure: 1.25 } } }`, marbles `#c8202e` and green, `{ type: 'placeDecor', source: 'decor:snowfall', at: { x: 0, y: 0 } }` and `{ type: 'decorScatter', sources: [the six], density: 0.5 }`.
- **Avoid:** the Red Bauble beside a red marble, which reads as a second marble; Decor in the middle of the frame where the run passes.
