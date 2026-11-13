# The film's look

Film dresses the track without changing a hit. Make it fit the song and the person's References: `get_state.references` and the images in `agent/references/`, which you can open. When they give you images or words, `run_command('agent.setReferences', { paths, text })`, `paths` being absolute image paths, copies them into `agent/references/`, replacing what was there.

Every field below is set with `{ type: 'updateFilm', film: { ... } }` in `project.execute` unless it says otherwise. Name only what changes; `null` returns a field to the theme's.

## Theme and Packs

- `{ type: 'applyTheme', theme: 'studio' }` wears one theme for the whole film: `pegboard`, `studio`, `neon` or an id from `get_state.packThemes`. A new project wears Pegboard: matte toy platforms on birch rods and the Silver Rail (`rail:silver`) for rails and the Bowl. A theme restyles what is there; Decor is never part of one.
- **Packs** are added per Mac, for every project. `get_state.packs` and `list_commands.packs` say which are `added` (Starter always, Studio on a fresh Mac) and `available` (Neon, Christmas). Wearing a theme or skin of an available Pack, or placing its Decor, adds it, and the reply says so. `run_command('film.addPack', { name })` or `{ path }` adds one, `film.removePack { name }` removes it.
- Every theme keeps what the project changed on `film.wall` and `film.lights`.
- Change the theme worn: `film: { theme: { base, parts, glowColor } }`. `parts` dresses a piece type, `{ platform: { skin: 'platform:copper' } }`, naming only what changes; `{ rail: null }` gives a part back to the base. `glowColor` replaces the marble-colored glowing edges of a theme that has them. `get_state.theme` shows it.
- Keep a look: `run_command('film.exportPack', { path, name, theme: true })` writes a Pack with it as a theme.

## Skins

- A body's skin is the film's, never the track's: `get_state.skins` lists what pieces, marbles and Groups wear over the theme, and a body shows its `skin` only when it isn't the theme's. A body wears its own skin, else its Group's, else the theme's.
- `{ type: 'applySkin', assetId, ids }` or `{ type: 'applySkin', assetId, pieceType }`, `marble` being a piece type too; `ids` takes pieces, marbles and Groups, and `fit: 'keep'` too. `list_commands` answers with `skins.builtIn` by part (`platform`, `rail`, `tunnel`, `windmill`, `bowl`, `marble`), each `{ id, label, from }`, and `skins.library`, the project's own. The same ids go in a theme's `parts`; one that doesn't exist or fit is an error.
- **Dress a section in one call**: pass the Group's id from `get_state.layers.groups`. The skin is then the Group's: its pieces of that kind wear it, the ones a refit makes later too, and a piece given its own keeps it. A Zigzag's second column wears the partner of the first's skin (Gold and Copper with Chrome Device, Silver with Dark Housing); a skin without a partner dresses both. A second-column platform given its own skin keeps it.
- One body's or Group's skin and fields: `{ type: 'setSkin', target: { kind: 'piece', id }, skin: { assetId?, colorSource?, onHit?, glowColor?, variant?, properties?, fit? } }`, `kind` being `piece`, `marble` or `group`; `skin: null` gives it back to its Group or theme. `colorSource` is `skin`, `marble` or `note`, `variant` such as `cats-eye` on Glass.
- **Fit**, for a library skin on a platform: `stretch` (the default) fills the platform; `keep` scales it evenly to the platform's smallest size, centered on the face the marble strikes. A body's size is never a change of its skin.

## Marbles and color

- **A marble has one color**, its `labelColor`: `{ type: 'updateMarble', marbleId, patch: { labelColor: '#ff1a2e' } }`, shown on its row and in the film; skins with `colorSource: 'marble'` and platforms with Color: Marble wear it. `get_state.marbles[].labelColor` says what it is.
- Marble skins: `marble:contrast` is the theme's (on Studio a deep glass marble in its color; elsewhere pearl on a dark wall or its color made deep on a light one). `marble:glass`, `marble:metal`, `marble:magic` and `marble:deep` look the same in every theme; Glass, Magic and Deep take the marble's color. `marble:pearl` asks for pearl. A marble in `get_state.marbles` names its `skin` only when it isn't the theme's.
- On the skin None (`marble:none`, `platform:none`) a marble is a plain Pegboard marble in its color and a piece wears its marble's color. On Pegboard and Wood skins, and in Track, a piece wears a soft toy color its marble gives it (rails and Bowls stay silver). A piece's or Decor's own `labelColor` is only its icon in Layers.

## Wall and light

- **Wall**: `film: { wall: { color, backgroundColor, kind, labelColor } }`. `color` is the wall you see; `backgroundColor` the **Background**, the room around it, seen only beyond the wall and in reflections; `kind` is `plain` (one smooth color, turning a theme's pattern off), `plaster`, `pegboard` (holes), `grid` or `none`; `labelColor` the plain Pegboard wall's color in Track, and the film's under `kind: 'none'`.
- **Light**: `film: { lights: { key: { color, strength, side, height, softness, exposure, bloom, pool } } }`. `strength` from 0, about 3 to 5 as usual; `side` -1 left to 1 right; `height` -1 below to 1 above; `softness`, `bloom` and `pool` 0 to 1, `pool` putting the light in a soft spot around the view so the wall falls off; `exposure` -3 to 3 stops. One Key Light, plus `added`, a list of `{ id, name, color, strength, side, height }` that `light.add` makes.
- `get_state.wall` and `get_state.lights` show what the film uses and, in `own`, what it sets on top of the theme. `run_command('edit.select', { select: ['wall'] })` or `['light:key']` shows that inspector to the person.

## Decor

Things on the wall behind the track, with no hitbox. Starter: Sphere, Ring, Cube, Particles (`decor:snowfall`) and Text. Christmas Pack: `decor:bauble-red`, `decor:bauble-gold`, `decor:snowflake-gold`, `decor:fairy-light`, `decor:gift-box`, `decor:star`. Make your own with `add_asset`.

- `{ type: 'placeDecor', source: 'decor:star', at: { x, y } }` puts one at a wall point.
- `get_state.decor` counts items and lists Patterns; `get_state({ only: ['decorItems'] })` lists each item's `id`, `source`, place, `scale`, `rotation`, `in` and `out`.
- Change items by id, never by sending `film.decor` whole: `{ type: 'addDecor', decor: { id: 'vine-lit', source, position: { x, y }, scale?, rotation?, in?, out?, hidden?, text? } }` adds or replaces one; `{ type: 'updateDecor', decorId, patch: { position: { y: 0.4 }, scale: 1.5, out: null } }` changes the fields named (`position`, `text` and `snowfall` field by field); `{ type: 'removeDecor', decorIds }` deletes, out of Groups and Patterns too. Ids have no dots: `vine-lit-3`, not `vine.lit.3`.
- **Moves With**: Decor with `follows` moves with what it names, like a child in Blender's Outliner: `{ kind: 'piece', id }` (it turns with the piece), `{ kind: 'marble', id }` (it moves with the marble and doesn't roll) or `{ kind: 'camera' }` (it stays in the frame). Its `position` is then from the piece's or marble's center in meters, or from the frame's center on a plane 0.5 m in front of the lens. `{ type: 'addDecor', decor: { source: 'decor:ring', follows: { kind: 'piece', id }, position: { x: 0, y: 0.02 } } }`. It keeps its own size, and goes when what it follows goes.
- **Particles**, drifting snow, sparks or dust over the whole frame, is one item that follows the camera: `{ type: 'placeDecor', source: 'decor:snowfall', at: { x: 0, y: 0 } }`.
- **Less is better**: Decor should never crowd the run. Keep side Decor inside the frame's width (see The camera). `problems` warns when Decor overlaps a path.

### Decor Patterns

A live arrangement of Decor, one row in Layers. `{ type: 'decorPattern', layout: 'row', sources: ['decor:star', 'decor:bauble-red'], at: { x, y }, count: 7 }` makes one, the sources in turn.

- `layout`: `row` (items `width` meters apart from `at`, along `rotation`), `zigzag` (a row stepping `height` to the side and back) or `scatter` (fills the free wall the camera shows beside the run, `density` 0 to 1, a new `seed` scatters again).
- `{ type: 'decorPattern', groupId, density: 0.3 }` changes one, keeping what isn't named, and makes its items again. Edit items one by one only after `{ type: 'flattenPattern', groupId }`, which keeps them in a plain Group.

## Words: Text

One Text, a Decor item, in one of two places. Ask "on the wall or on the screen?".

- **On the wall**, among the pieces and lit like them: `run_command('film.addText', { text, at: { x, y }, size, color, in, out })`, only `text` needed, `size` the letter height in meters.
- **On the screen**, flat over the film, sharp whatever the camera does: `run_command('film.addText', { text, place: 'screen', style, color, plate, in, out })`. `style` is `caption` (default, near the top), `songName` (upper third) or `endCard` (center): Song Name shows the first 3 s, a Caption 3 s from the playhead, an End Card the last 3 s; `in` and `out` override them. A section's title is a `caption`, bold white with a dark outline, shown 1 to 2 s before the section changes. `plate: true` puts a soft dark box behind it. A reply notes Texts on the screen at once, such as a caption running into the End Card's last 3 s.
- `get_state.decor.texts` lists both with their `place`. Change one with `{ type: 'updateDecor', decorId, patch: { text: { body: 'New words' } } }`, `text` being `{ body, font, size, color?, screen?: { style, plate? } }`: on the wall the letter height is `size` meters times `scale`, on the screen `size` is a share of the frame's height. `text.screen` moves it onto the screen, `text: { screen: null }` back onto the wall.
- `font` is `Bfont Regular` or a `.ttf` or `.otf` in the project.

## Timing

The film opens at 0 on the timeline, always. To open later in the song, trim its start: see building-a-track, A shorter film.

Every time in the film is the same kind of value: Decor's `in` and `out` (a Text's too) and a shot's `time`. It is seconds, or a moment that moves with the music:

- `{ markerId, offset }`: `offset` seconds after a Marker (`get_state.markers`), such as `in: { markerId: 'marker-drop', offset: -0.2 }`
- `{ hitId, offset }`: `offset` seconds after a note, any marble's or Backing's (`hitList` rows)

`offset` may be left out. A time at a note or a Marker follows it when a song moves or its start is trimmed, so time what belongs to a song moment to that moment and it never drifts. `get_state` shows the note or Marker and, beside it, the seconds it stands at now: `in` with `inSeconds`, `out` with `outSeconds`, a shot's `time` with `seconds`. Removing the note or Marker turns the time into those seconds, and the reply says so. Plain seconds stay where they are whatever the song does.

## Triggers

The app writes the film's timing into Blender on every sync as keyed custom properties, so anything there can react without Python:

- On each piece's and marble's holder, and copied onto its skin's objects: `Hit · pulse` (1 on the hit's frame, gone 0.25 s later), `Hit · since` (seconds since its last hit, 1000 before the first), `Hit · until` (seconds to the next, 1000 after the last), `Hit · count` (hits so far), and `Hit · velocity` and `Hit · pitch` of the last hit. A piece's hits are the notes it sounds, a rail's or windmill's its contacts, a marble's the notes it strikes.
- On the Scene, per Marker (building-a-track, Songs and project): `Marker · Drop · pulse`, `since`, `until`, `on` (1 from the Marker to the next one) and `progress` (0 to 1 over that span); while a song has a tempo, `Bar · pulse`, `since`, `until`, `count` and `progress` (0 to 1 over each bar). Each Marker is also a timeline marker.
- `MidiMarble · Events`: a point per struck note, with `time`, `pitch`, `velocity`, `marble` and `piece`, for Blender node trees that draw sparks or rings from each point's age.
- To hook one up: right-click it in Custom Properties › `Copy As New Driver`, then `Paste Driver` on the target and type its shape in the expression, such as `exp(-var/0.1)` (a flash), `fmod(var, 2)` (alternate) or `var*radians(30)` (a wheel stepping per hit). In a material an Attribute node reads `Hit · since` with type Object and `Marker · Drop · on` with type View Layer. Keep to Blender's simple expressions: the film render runs no Python.
- On Hit's Press, Wobble and Glow read `Hit · since`. Never key a Trigger by hand: the next sync rewrites it.

## The camera

`get_state.camera` shows it; set it with `film: { camera: { ... } }`. Lengths are meters, angles radians.

| Field | Default | What it does |
| --- | --- | --- |
| `auto` | `true` | Follow Marbles. Off leaves the camera frozen for Blender: use it only with Open in Blender. It goes off when the person edits the camera in Blender; on discards that edit |
| `distance` | 0.55 | How close. In 9:16 the frame shows about `0.68 × distance` of wall across from the front, `0.79 × distance` at the default tilt |
| `tilt` | 0.56 | How far from straight on, looking along the wall from the `turn` side |
| `turn` | 1.66 (95°) | Where around the marbles it stands, 0 to 2π from straight below. 95° stands 32° right of straight on, nearly level, as the reference: the two columns read as separate rows. 225° is above left and shows the platforms' tops |
| `sway` | 0 | 0 to 1, how much the view leans and rolls with the run. 0 keeps the wall upright, as the reference; 1 from above left leans 30° |
| `focusMarbleId` | first marble | The marble kept when they don't all fit |
| `shots` | none | Moves at given times |

With more than one marble the camera widens beyond `distance` when it must, to a limit, then keeps the leading marble.

**Shots**: `run_command('camera.addShot', { time, distance, hold })`, no arguments for the playhead. Without `distance` it stands at 0.7 × the camera's, the usual push-in; about 1.6 × is wide and 0.45 × a close-up. `hold` is seconds before easing back, 2 by default, 0 until the next shot. A closer shot can lose a marble, and `problems` says so. To change or remove shots, set the whole `camera.shots` list, each `{ id, time, distance, hold? }`.

## Judging it

- `preview_frame(time)` shows a Blender frame. Look near the start, at a busy moment and at the end. Can you read the marble against the wall? Does the wall feel like the place the song asks for? Is one thing the brightest in the frame? Is the hook, if there is one, in the first second?
- **For timing** (a burst on a hit, a Text changing), `preview_clip({ from: 12.2, to: 13.4 })`: one contact sheet of Film's background frames, Blender's look with lights, glow and fog, 360 px wide, each with its time. At most 30 frames, up to every frame at 30 fps: a 1 s stretch shows every other frame, a 6 s one about four a second. A higher `fps` than fits is lowered, and `notes` says so.
- Rendered frames come at once; new ones take about a quarter second each, longer with fog, and the first call after a change a few seconds more.
- With FFmpeg it also writes a silent MP4, `movie`, in `agent/clips/`: tell the person its path. A clip of the same stretch replaces the last.
- Then `run_command('play.range', { from, to })` for the person, and ask them.

## Export

- `run_command('file.export', { quality: 'draft' })`: 720p with the film's full look, glow, mist and reactions, in a few minutes, to check the whole film. `final` is 1080p with less noise and takes about five times as long. `get_state.quality` holds the choice; `film: { quality }` takes `draft` or `final` too.
- `path`, an absolute `.mp4` path, if wanted; else it lands in the project's `renders` folder.
- **A stretch**: `run_command('file.export', { quality: 'final', from: 12, to: 16 })`, the same frames and sound as the whole film there, named `Song 12-16s.mp4` without `path` so it never replaces the film. Use it to check a moment at full quality before a long Final.
- **Estimate**: the call answers within seconds with `estimate: { seconds, words: 'About 25 minutes', from }`, from the last film of that quality on this Mac scaled by this scene's background frames, so fog and many Decor items count. Before any film of that quality, `from` says it is a rough guess from one Blender frame; with no frame either it is null. The film has started by then: tell the person the estimate, and `film.cancelExport` stops it if they'd rather not wait.
- **Progress**: `run_command('export.status')` answers at once: `running`, `phase`, `frame` of `frames`, `elapsedSeconds`, `leftSeconds` and `left` in words; once it ends, `result.path` or `error`. Poll it about every minute. A second `file.export` while one runs is refused; `film.cancelExport` stops it.

## A Christmas look

The Christmas Pack brings skins and Decor but no theme. One `project.execute` sets this look:

- `{ type: 'applyTheme', theme: 'studio' }`, then `{ type: 'updateFilm', film: { theme: { parts: { platform: { skin: 'platform:gift' }, rail: { skin: 'rail:candy' }, marble: { skin: 'marble:glass', colorSource: 'marble' } } } } }`. Green Glass is `marble:glass-green`.
- `wall: { color: '#d6d8d6', backgroundColor: '#c8cdd2', kind: 'plain' }` and `lights: { key: { color: '#fff8f0', strength: 3, exposure: 1.25, softness: 0.55, pool: 1 } }`.
- Red or green marbles: `{ type: 'updateMarble', marbleId, patch: { labelColor: '#c8202e' } }`.
- Snow (`decor:snowfall`) and a Scatter of the six items: `{ type: 'decorPattern', layout: 'scatter', sources: [...], density: 0.5 }`. Beside a red marble leave out `decor:bauble-red`, which reads as a second marble.
