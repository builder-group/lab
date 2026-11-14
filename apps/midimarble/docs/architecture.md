# Architecture

How MidiMarble is built. Product behavior is in [ux.md](ux.md), target films and measured limits in [references.md](references.md). Details of one function live in its comments; this page says where things are and the rules between them.

## Stack

- **Host:** Tauri 2 on macOS, from the community `desktop-tauri` template. The Rust host owns files, packages and processes: Blender, FFmpeg, the agent CLIs and the split helper (Split into Parts).
- **UI:** React, TanStack Router and Tailwind, structured by the community [React project structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md); Rust by the [Rust project structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-rust.md).
- **State:** `feature-state` atoms and `Cx` owners following the lab rules
- **Track view:** Three.js
- **Physics:** Rapier's deterministic WASM build (`@dimforge/rapier3d-deterministic-compat`) in Web Workers. The same simulation runs headless in Node for tests and fixtures.
- **Documents:** JSON validated with Zod and versioned with [`versjon`](https://www.npmjs.com/package/versjon), so an old file fails with a clear message
- **Blender:** a bundled Python worker in a dedicated Blender process. The app never installs a Blender add-on or changes Blender preferences.

## Units and time

Distances are meters and angles radians, matching Blender. New projects use a kit 1.5 times the Marble Race Kit (`KIT_SCALE` in `simulation/pieces.ts`): 24 mm marbles and platforms 3 cm long, 1.2 cm thick and 13 cm deep. `PLACEMENT_LENGTH` (9 cm) spaces hops and columns. Colliders keep a fixed depth (`COLLIDER_DEPTH`, 4.5 cm), so Depth is visual. Time is seconds on one shared timeline whose 0 is the film's first frame. Physics runs at a fixed 240 Hz; render frame rates are derived from it at export.

## Data model

The project document is plain typed records in `project/schema.ts`; behavior lives in plain modules that read and write them, and nothing in the file is a class.

```ts
Project { $schema: 'marble-project@7', id, title, revision, format, length, gravity, songs, markers, marbles, track: { pieces, groups }, film }
Song    { id, name, kind, path?, start, trimStart?, trimEnd?, tempo?, backing, backingSound?, backingLevel?, parts? }   // any number
Marker  { id, name, time, songId? }                                                           // in time order
SongPart { id, name, kind: 'melodic' | 'drums', audio, notes }                                // a split recording's
PartNote { time, pitch?, velocity?, duration? }                                               // time is seconds into the recording
Marble  { id, name, labelColor, sound, radius, start: { position, time, velocity?, spin? }, guide?: { points }, hits, handOvers?, waitsFrom? }
Hit     { id, time, pitch?, velocity?, duration?, songId? }
Piece   { id, name?, labelColor?, type, layout?, params, angle, place, path? }
Group   { id, name, marbleId?, pieceIds, pattern?: { kind, hitIds, width, bounce, maxTilt? } }
Film    { theme, wall, lights, image?, skins, decor, decorGroups, madeInBlender, quality, camera }
FilmSkin { target: { kind: 'piece' | 'marble' | 'group', id }, skin: { assetId?, colorSource?, onHit?, glowColor?, variant?, properties?, fit? } }
Decor   { id, name, source, follows?, position, scale, rotation, reactsTo?, pulse?, burst?, … }
```

**Nothing in `film` can change how a marble runs.** A piece or marble is physics plus the helpers that organize it (name, label color); what it wears is `film.skins`, so a skin edit leaves `track.pieces` and `marbles` the same objects and no run starts. `createPlan` and `simulate` take `TRunInput`, which leaves `film` out, so the compiler proves it; lint refuses a read of `film` in `simulation`, and a test with randomized `film` values checks the result stays identical. The builder reads the camera by decision: its bands (`frameBand`, `stageBand`) are a share of the film frame.

**No migrations.** The app hasn't shipped, so `parseProject` refuses any version but `marble-project@7` in plain words, and there are no converters: a change to the data model changes the fixtures with it.

**Edits are commands** on an immutable document with undo and redo: `project/commands.ts` is one Zod union with an example beside each command, for agents too. `add` replaces what has the same ID, `update` patches fields and deletes one with `null`, `remove` also takes what can't stand without it. What hangs on a body is taken once per batch (`withBodiesOnly`): a skin entry whose piece, marble or Group is gone, and Decor that moved with a piece or marble that is gone, so a batch that takes a piece out and puts it back under its ID, as a refit does, keeps both. Commands copy on write, so an unchanged section keeps its identity. Each batch increments `revision`, so asynchronous work can detect intervening edits.

**A piece's `place`** is one of three; `building/attach.ts` converts between them keeping the world pose:

- **`free`:** `{kind: 'free', position}`, environment the marbles may strike
- **`follows`:** `{kind: 'follows', marbleId, hitId, contactAt?, offset?}`: tied to a moment of a marble's run, entering it at the hit time plus its `entryDelay` (up to `ANCHOR_DELAY`, 10 s). It never sounds the hit.
- **`plays`:** `{kind: 'plays', marbleId, hitId, contactAt}`: a music piece (platforms only) that sounds that hit and is placed by construction. `linkPieceToHit` refuses scenery and a hit another piece already sounds.

**Gravity** (0.05 to 2, `DEFAULT_GRAVITY` 0.25) scales Earth's gravity everywhere: the Rapier world, the ballistic extrapolation, the pace and the assists' speed thresholds. Speeds at a fixed rhythm scale linearly with it, so `IMPACT_SPEED`, `MIN_ARRIVAL` and `FAST_ARRIVAL` do, and the launch takeoff with its square root.

**Music:**

- **Songs** reference package-relative files with the timeline `start` they begin at. A hit's time is absolute, so physics and audio never need songs to place one; `songId` ties a hit to its song. `moveSong` is the one command that changes a song's `start`, shifting its Backing, its tied hits and the start of a marble that plays only it (`playsOnlySong`), before 0 if need be; only a note it plays limits how early it starts (`earliestSongStart`), and the edit rule sees the move as the same run later (`isWholeRunMoved`). Drags land on `SONG_MOVE_STEP` (`building/move-song.ts`), whole intervals of 6 physics steps. A recording's `start` may be negative, cutting what falls before 0.
- **Trim:** `trimStart` and `trimEnd` are the part of its file a song plays, in the file's seconds, absent at the file's own edge; `start` stays where the file's 0 is. Only `trimSong` sets them, made by `trimSongCommands` (`building/move-song.ts`) for the clip's ends, the inspector and agents alike. It keeps the trim inside `songFileSpan` (a recording's decoded length, a MIDI song's notes) and `MIN_SONG_LENGTH`, and a start trim adds the `moveSong` that ripples the song earlier by whole `SONG_MOVE_STEP`s, so tied hits, Backing and the hand-overs of a marble that plays only it shift exactly.
- **Outside the song** is `isOutsideSong` (`project/song-trim.ts`): onsets from the trimmed start up to, not including, the trimmed end are inside. Outside hits keep their place, so dragging back out restores them to the bit, and stay in the run, silent. A hit cut off the start may lie before 0, the only hit an edit lets lie there (`noteBeforeZero`); once the start is trimmed `earliestSongStart` counts neither outside hits nor releases. `notesOutsideSong` lists them for the tip (`outsideIssues` in `export-preflight.ts`, kind `outside`) and Remove Notes Outside the Song (`SourcesCx.removeNotesOutside`, through `deleteHitCommands`).
- **Markers:** `project.markers`, named moments in time order, beside the songs and never in `film`, as they are the music's timeline; the simulation never reads them. A Marker with a `songId` moves with that song as its tied hits do, may lie before 0 after a trim as its notes may, and stays untied in place when the song is removed. The commands are `addMarker`, `updateMarker` and `removeMarker`; `addMarkerCommands` (`project/markers.ts`) is the person's M, named "Marker 3" and tied to the song heard at the playhead. The ruler draws them (`studio/timeline/MarkerFlags.tsx`), with selection keys `marker:<id>`.
- **Where a song's span is read:** the clip (`songSpan` in `studio/timeline/piano-roll.ts`) and its waveform, the piano roll and note overview, the part lanes (`isPartNoteShown`, `partNoteKeys`, `partNoteHandOver`), the sound (`soundingMarbles`, `backingVoices` through `playedBacking`, `mixAudioSource`'s `part` in `renderProjectAudio`), the lit keys (`noteSpans`), Fit to Song and the tail (`lastHitTime`, `lastPlayingMarbles`, `songFitEnd`, through `playedHits`), suggested notes and onset snapping, `SourcesCx.earliestStart`, the header's length and `get_state` (`trim`, `plays`, `notesOutside`).
- **Backing** is a song's `backing`, hits no marble plays, with the General MIDI program `backingSound` (absent is piano). Every note sits on exactly one marble or in Backing, and hit IDs are unique across both. Commands address Backing with the marble ID `BACKING_ID` (`'backing'`). `assignNotesCommands` (`building/assign-notes.ts`) moves hits keeping their IDs: a platform whose hit leaves its marble is freed in place, a following piece re-ties to the nearest remaining hit. `removeMarble`, every way to delete a marble, gives a MIDI song's hits back to that song's Backing with their IDs in the same edit (`backingOnDelete`); a recording's hits and untied ones go with the marble.
- **Parts:** a split recording's `parts` are the players Split into Parts found, each with its sound in the package and the notes it suggests (`notes`), read-only: never hits, never Backing. A part note's `time` is seconds into the recording, so `moveSong` needs nothing for it and `partNoteTime` places it. Which marble plays a part note is derived on each draw, never stored: `partNotePlayers` (`music/split-parts.ts`) matches a marble's hit tied to the song within 20 ms and of the same pitch (any for the drums), and the first in marble order owns it (`partNotesTakenBy`). Its selection key is `partnote:<songId>:<partId>:<time>:<pitch>` (`toPartNoteKey`); `selectedPartNotes` reads a selection that is one part's notes. Remove Parts drops `parts`, and marbles keep their hits.
- **One hand-over:** `handNotes` (`track/hand-notes.ts`), behind 1 to 9, Played By, the inspector's Marble field and agents, moves hits with `assignNotesCommands`. Given a part's notes it goes to `handPartNotes`, planned by `partNoteHandOver`: the owner's hit moves (platform along), a free note gets a new hit tied to the song, a note closer than `MIN_HIT_GAP` to the target's notes stays, other matches go with `deleteHitCommands`, and None (Backing's key, 0) deletes the owner's hit. Give Part a Marble is `handPartNotes` over the whole part to `'new'`; `song.giveMarble` is the same with a range and a marble or null.
- **Sound:** `renderMarbles` synthesizes marbles as short strikes and each song's Backing on its own channel, and `renderProjectAudio` mixes them with every recording, so playback and the film's soundtrack match. A recording's notes never sound on a marble or in its Backing: the recording plays them. Synthesis runs on the main thread in 8 ms slices. A marble's `level` and a song's `backingLevel` are dB; absent, `renderMix` puts the melody on top. Mute and Solo are view state (`StudioCx.$mix`, `music/mix.ts`), keyed by marble, song and part (`<songId>/<partId>`). `audibleProject` plays a split recording whole until one of its parts is muted or soloed, then as the parts heard; `soundtrackProject` ignores parts, so the film always has the whole recording.

**Film data:**

- `project/film-layers.ts` is the table of the lists under `film` that show as layers, for what treats them alike (Undo names, agent presence, Rename, selection keys)
- **Skins:** `film.skins` holds at most one entry per target, set by `setSkin` (null takes it away). A body wears its own entry over its Group's over its theme's part (`skinOf` in `scene/body-skins.ts`, then `resolveSkinLook`): field by field while both name the same skin, its own alone when it names another. A Group's entry is how "dress this Zigzag" is stored, so a Pattern's refit, which keeps its Group's ID, keeps its skin, and Rebuild From Here puts back entries for the pieces it makes again on the same notes (`withSkinsOf`). A Group's skin dresses only its pieces of that skin's kind; a library skin names none and dresses them all.
- **Fit** (`fit`: `stretch`, absent, or `keep`) is how a library skin takes a platform's size; it is never a change over the theme, so the Theme row doesn't count it and Reset keeps it. Select Same Skin is `sameSkinBodies` (`project-themes.ts`), by the skin id each body shows.
- **Theme:** `film.theme` is a built-in base, its parts and a Pack theme's own Wall, Lights and Image (`theme.wall`, `theme.lights`, `theme.image`). The project's changes live only on `film.wall`, `film.lights` and `film.image` (Exposure in stops on top of the theme's, Bloom 0 to 1, sent as the scene description's `image` to `set_scene_look` in `themes.py`) and survive every switch of theme; the Theme row's Reset clears them. `scene/project-themes.ts` resolves it and owns the switches, each one `updateFilm`, so one Undo restores what a switch replaced. The defaults in `BASE_SCENES` mirror `THEMES` in `themes.py`.
- **Decor:** `film.decor` items name a built-in id from `blender/mm_worker/decor_catalog.json` (read by app and worker), a package asset, or `text`. `film.decorGroups` keep Decor together like `track.groups`: a plain Group, an Array (`line` or `zigzag`) or a Scatter (`scatter`), whose items `film/decor-patterns.ts` makes again on each change, reusing their IDs so Blender updates them in place; Flatten drops the `pattern`. Scatter (`film/decor-scatter.ts`) is pure and deterministic for a seed. `reactsTo` names what a reacting item reacts to (the body it moves with, a marble's notes or a Marker), with `pulse` or `burst` holding its settings.
- **Text** is a Decor whose `source` is `text`: `text` holds its letters (`body`, `font`, `size`, `color`) and, for one on the screen, `screen: { style, plate? }`. The scene description sends every Text to Blender in `wallTexts` by its Decor key, one on the screen with its `style`; `walltext.py` writes both, into the film's scene or the screen's (The screen). What Blender reports of objects made there is session state, never saved.
- **Moves With:** a Decor's `follows` names what it moves with, one level: a piece (its `position` and `rotation` in the piece's frame, so it turns with it), a marble (from its center, never rolling) or the camera (from the frame's center on a plane `CAMERA_DECOR_DISTANCE`, 0.5 m, in front of the lens). Particles follow the camera, as `effectDefaults` makes them. It keeps its own size. `decorWallPose` (`scene/decor.ts`) is where it shows on the wall at a time; `followCommands` ties or unties it keeping that spot. Only Decor on the wall (`isOnWall`) takes part in overlap tips, Move Clear and Scatter's spacing. Layers lists it under what it follows (`buildOutline`).

**One timing.** Every timed field, Decor's and Made in Blender's `in` and `out` and a Shot's `time`, is a `TTime` (`project/schema.ts`): seconds, `{ hitId, offset? }` or `{ markerId, offset? }`. A note's ID is unique across marbles and Backing, so an anchor names no marble and survives `assignHits`. `project/timing.ts` is the one place that reads them (`resolveTime`, `timedSpan`, `resolvedTiming`, `timedShots`), so whatever moves a note or a Marker moves what is anchored to it. `applyProjectCommands` ends in `withTimesKept`: an anchor whose note or Marker the edit removed becomes the seconds it stood at, with a notice (`timesTurnedPlain`), and an anchor that never existed is refused. Blender only gets seconds.

**Groups and Patterns:** `track.groups` with a `pattern` is a live Pattern, without one a plain Group (`track/group-commands.ts`). A Group is a list beside ordinary pieces, read only by the strip, Layers and the inspector. A Pattern stores the hits it plays (`hitIds`); its verdict is never stored.

`building/patterns/` holds the contract and `PATTERNS` (`registry.ts`). A Pattern is a pure function: arrival, hits and settings in; pieces, exit and a verdict per hit out. Each kind is one file (`zigzag.ts`, `staircase.ts`, `long-rail.ts`, `switchback.ts`) with its label, input (notes or silence), defaults and `fit`, so a new kind is that file and a line in `PATTERNS`; the bar, words, commands, `get_state.patterns` and the stored kind read from there. `checkPattern(project, ask, { sim })` asks the whole song and changes nothing; its `commands` are the only thing ever applied. Checks run in `pattern.worker.ts`, so Stop ends the worker and starts another. `track/PatternsCx.ts` owns runs and previews. `scripts/pattern-measure.ts` measures how often Patterns fit (references.md).

## Pieces

Each piece type is one definition in `pieceDefinitions` (`simulation/pieces.ts`): its physics shape from parameters, a parameter schema with defaults and limits, a placement rule that puts its contact surface at a run point, optional dynamics (a windmill's hinge with damping or motor), its `layout` kind, canvas colors and Insert tile. Its skins are in `skin_catalog.json`.

- **Platform:** a box whose top face is the contact surface
- **Rail:** thin rounded segments in the marble plane; the two-wire look is visual. Its paths are drawn (`path.points`, `path.paths`) or generated from parameters by its layout (`generatedGeometry` in `piece-layout.ts`): `curve`, `c`, `chain` and `switchback`. One material, one skin, one row. A free Rail with generated paths has its entry point as its transform.
- **Tunnel:** a rail floor with a ceiling; Blender hides the marble inside
- **Windmill:** a hub turning only around the wall normal; its angle is recorded every step and becomes rotation keyframes
- **Bowl** (`catcher`, `bowlGeometry`): one wire along an arc from rim to rim, both rims curling over the center, restitution 0.1. `bowlCatch` says whether the marble lands and stays.
- **Start rail** (`building/start-rail.ts`): Build Entire Track's free Rail at each bare marble's release, 6 cm at 10° or steeper with a stop past its end. The marble then falls as one released without a rail, so the first strike is as firm, and the release moves earlier by the time the rail takes. `landingOffset` keeps where the marble lands, since its band lies there.

Rails, tunnels and windmills are scenery: they follow upstream edits like platforms but never sound a hit, and the next platform is placed where the marble actually is, so hits stay on time whatever the gap piece does. Gap suggestions (`building/gap-pieces.ts`) search their parameters by simulation and report honestly whether the result stays in frame and near the pace; their search is described in its comments.

### Add a piece type

A type with an existing `layout` other than `path` or `tube`. `track/piece-registry.test.ts` names the parts of steps 1 to 4 a type lacks; `scene/skin-catalog.test.ts` and `scene/packs.test.ts` cover 3, 5 and 6.

1. **Definition:** add it to `pieceDefinitions` in `simulation/pieces.ts`. Insert, the tool and its key, ⌘K, the Insert menu and the canvas colors read it. Pick a free letter for `tile.shortcut`, or leave it out.
2. **Icon:** `pieceIcons` in `canvas/piece-icons.tsx`
3. **Catalog:** an element in `blender/mm_worker/skin_catalog.json` with at least three skins and each theme's skin for it. The schema and the pickers read this file.
4. **Builder:** the table in `build_spec` in `blender/mm_worker/skins.py`
5. **Pack:** an item per offered skin in the `pack.json` of the bundled Pack whose theme wears it, `Starter` for the None and plain skins (`packs.test.ts` holds every offered skin in exactly one)
6. **Previews:** a PNG per skin in `public/skins/`, `<element>-<name>.png` named by its `preview` in `skin_catalog.json`, from `blender/tests/render_previews.py`, which renders every skin and Decor item in one light, camera and backdrop
7. **Words:** its name in `docs/words.md` and `src-tauri/src/modules/mcp/guides/words.md`

The app's look draws every type in its toy colors (`toyPieceColors` in `scene/display-colors.ts`). The Python worker can't read the definition: a `rotor` type also goes in `layout` in `assets.py` and the windmill checks in `skins.py` and `contacts.py`. A type drawn with the path tool also goes through `isPathPieceType` and `pieceToolCommand` in `studio/commands.ts`.

A new `layout` kind goes in `TPieceLayoutKind` (`simulation/types.ts`). Only `PieceBody` fails to compile without it; elsewhere a missing kind falls through to another's behavior, so go through these by hand:

1. **Build:** `layoutAtMarble`, `layoutAtContact` and `layoutFree` in `simulation/piece-layout.ts`, colliders from `simulation/shapes.ts`
2. **Outline and picking:** `pieceOutline` in `scene/track-geometry.ts`, `pieceScreenOutline` in `canvas/selection-hull.ts`, and what `TrackCx` picks
3. **Drawing:** `PieceBody` in `canvas/PieceShapes.tsx`, `canvas/path-meshes.ts` for 3D, `track/PiecePreview.tsx` for the tile
4. **Placing:** `followerAt` in `building/place-piece.ts`, and drag snapping in `TrackCx`
5. **Editing:** `track/PieceInspector.tsx`, `track/piece-panels.ts`, handles in `track/TrackCanvas.tsx`
6. **Blender:** `layout` in `assets.py`, and the kind checks there and in `skins.py` and `contacts.py`

### Add a film layer

A new list under `film` that shows as a layer. `studio/film-layer-registry.test.ts` names the parts of steps 2 to 4, 6 and 8 a layer lacks, once `LAYER_PARTS` there has its kind.

1. **Schema:** the list in `film` in `project/schema.ts`, changed through `updateFilm`
2. **Table:** `FILM_LAYERS` in `project/film-layers.ts`, with key helpers in `project/selection.ts`
3. **Layers:** `buildOutline` and `isFilmRow` in `studio/outline.ts`, drawn in `studio/Sidebar.tsx`
4. **Inspector:** `selectedTarget` in `studio/inspector-target.ts` (and `FILM_ONLY_TARGETS` when Track has no such layer), and its case in `studio/Inspector.tsx`
5. **Commands:** `studio/commands.ts`, the right-click menu in `studio/menus.ts`, ⌘C through `studio/clipboard.ts`
6. **Agents:** `projectState` and `resolveSelection` in `mcp/mcp-state.ts`
7. **The app's look in Film:** `film/AppLookPreviewCx.ts` and `film/AppLookPreview.tsx`, when it shows there; pieces and marbles come from `canvas/app-look.ts`, as in Track's 3D and Camera views
8. **Blender:** the scene description in `scene/scene-builder.ts`, and a module in `blender/mm_worker/` that `scene.py` calls
9. **Words:** its name in `docs/words.md` and the MCP guide's `words.md`

## Engine and builder

Two layers with one direction, which lint enforces: the engine knows nothing of the builder.

- **Engine (`simulation`):** pieces, physics, a run in hops from hand-overs, and the results. It answers "what happens if the track is this?" and never decides what to place.
- **Builder (`building`):** what to place, tilt or take up: Auto place, gap pieces, the edit rule, Build Entire Track, Fix, Patterns and the track's Problems. It only asks the engine, through `TSimulator` or a `simulate` function. The workers and their client live here, as they answer builder requests from the hops they keep.

Two builder numbers stay in `simulation` because something below `building` needs them: the pace on `TSimulationResult`, read by `camera`, and piece defaults such as a platform's bounce. The stage band and guide lines are in `scene` (`stage-band.ts`), since the view fits around them; a marble's own band is the builder's (`building/frame-band.ts`).

## Engine

A run is hops: one short Rapier world per stretch between a marble's notes, from a hand-over (position, velocity, rotation, spin, windmills' pose and spin) to the next note. A chain of hops is the same run as one long world to the bit, on every fixture (`hops.test.ts`). That rests on:

- **Wires are one surface.** A wire's capsules become one trimesh with `FIX_INTERNAL_EDGES`, and every world solves 8 iterations and recycles no contact (a `filterContactPair` hook on the marble). A capsule chain amplified a 1e-3 m/s change entering a rail thousands of times; as one surface the fixtures' rails stay under 4 mm of spread (`rail-gain.e2e.test.ts`). A piece the marble doesn't touch changes no bit of its run, so other marbles' pieces need no separate worlds.
- **A hop is kept** (`walkHops`, `hopKey`, `reachKeyOf`) by what it starts from, the pieces it places (by piece, not by where they fall among the song's events, so a piece added or taken out earlier leaves it kept) and what its path comes within 3 cm of, and while its marbles stay above the fall limit; one a marble fell out of answers only for the same limit (`fallsAlike`). Asked again, it answers from the store and no step runs. The store is per simulator, least recently used out past 1.5 million samples.
- **A run goes on from a checkpoint** (`resumeWalk`): the walk as it stood before a hop that had to run, kept with what of the plan it had read to get there, each marble's boundaries up to `readUntil` and its events before that, the releases, stored hand-overs and free pieces. A plan that agrees on all that walks to the same state, so a search's trials at a note start from the hand-over before it instead of the release, and come out the same to the bit (`hops.test.ts`). A simulator keeps 24, least recently used out. Runs with a horizon or a stop, and walks with a windmill, start from the release.
- **Order.** Marbles take hops in turn, whichever ends soonest first, so whatever a hop could meet has been placed. A hop of another marble that ran first and now comes near a new piece is taken back and runs again (`takeBackMissed`). Marbles that may touch (`findMeeting`, `shareWorld`) run in one world, as does a windmill struck by two marbles in one stretch. Past 64 such meetings in a run, a meeting runs in no shared world and reads as the marbles touching there, so the run never passes it unsaid.
- **Hand-overs are saved** with the project (`handOvers`, `waitsFrom`): after an edit the chain has seams a run from the release can't give. Samples aren't saved; opening a project runs each hop again from its hand-over, the same to the bit in one engine build (`resume.e2e.test.ts`), about 100 bytes per note. A stored hand-over stands while the hop before lands within 1 cm and 10 cm/s of it.
- **Coordinates.** A hand-over's `position` is in its hop's world and `origin` is where that world's zero stands on the wall, so moving later hops is an addition that keeps their bits. Rapier rounds to 32 bits, so a shifted hop re-run in wall coordinates would come out up to 32 cm off.

Runs and results:

- `simulate` walks the hops and builds samples, contacts and hit errors in one `TSimulationResult`; `walk` gives the edit rule the hops themselves
- `isSameRunInput` decides whether a run is needed: `marbles` and `track.pieces` by identity, `gravity` and `length` by value. A film edit only moves the shown result to the new revision in `SimulationCx`, the one place a result changes revision.
- A `horizon` stops a run that many seconds after the first hop it has to run, which serves a drag. Rapier's clock stands still while it steps.
- `place` builds a piece for a hit dot: the contact surface goes where the marble is at the hit time, offset by its radius along the normal, so timing is correct by construction and only the angle changes the future.

**Contacts** record time, piece, marble and the approach `speed` along the contact normal. A marble that comes 1 mm off a piece and back within 0.5 mm starts a new contact (`recordReturns`), since Rapier's 2 cm speculative margin alone misses low rebounds. That margin also reports contacts up to 2 cm before a touch that may never come, so a check that must know the marble is really on a piece reads its path: Back on Rail (`railReturns`) counts a marble within 1.5 mm of the rail for at least 0.08 s, where a graze of a rail's end lasts 0.04 s.

**A hit is valid** when its marble first touches its linked piece within 20 ms of the hit time at `IMPACT_SPEED` (0.3 m/s at Earth's gravity, scaled) or faster; a slower first contact is `missed` with `reason: 'resting'`. Unexpected contacts, marble collisions included, are reported separately.

### Frame bands and descent pace

`building/frame-band.ts`, `scene/stage-band.ts`, `simulation/pace.ts`.

- **Guide line.** A marble's `guide.points`, highest to lowest, is the line its run stays near; absent is straight down from the release. It is how the builder judges closeness, so `simulate` never reads it. Auto place, gap pieces and Build Entire Track aim at the band centered on it, a Zigzag's columns stand either side of it and a Staircase's steps on it. An agent sets it with `updateMarble`; a person can't edit it yet.
- **Bands.** `frameBand` is where a marble aims and `stageBand` the limit every placement stays inside and a view fits around. One marble's band is 1.5 film frames wide at the camera's distance (`BAND_FRAMES`, 0.49 m at the defaults), which leaves Curved Rails room in the reference's gaps. With several marbles each band is 0.26 m wide (`MARBLE_HALF_WIDTH`), side by side `MARBLE_SPACING` (0.26 m) apart in release order. Open hits report `outOfFrame` against their band.
- **Pace.** `paceRate` is (1 − e) / (1 + e) · g · T / 2 for the default bounce e and the median interval T of all marbles' hits up to 0.8 s, at least `columnRate(T, g)` (the rate that leaves a zigzag's bounce `COLUMN_CLEARANCE`, 5 cm, under the bar it passes; derived in `pace.ts`), clamped to 0.05 to 0.8 m/s. `descentPace` anchors y*(t) at the earliest hit with a dot; `simulate` returns it for the camera. Auto place aims each bar's bounce at the pace's drop; only several marbles keep to the shared height, within `PACE_LIMIT` (0.25 m).

## Builder

**Auto place** (`building/auto-place.ts`) promises a platform whose tilt and bounce play its note and send the marble on: the next dot near the pace, the run in its band with room for the next platform, and the marble still falling at `IMPACT_SPEED` at the next note. It never breaks another marble's note that was on time (`crossesOtherMarbles`), and gap pieces never touch another marble or its pieces. When no angle passes it says why and places nothing. Its checks, score, search order and fallbacks are in its comments. Shared helpers: `trials.ts`, `other-marbles.ts`, `long-gap.ts`.

**How long a rest is.** This paragraph is the one place for the number. A rest is a silence between two of a marble's notes longer than `longGapThreshold(project)` (`building/long-gap.ts`): the interval at which a bounce at the pace would rise more than `MAX_BOUNCE_RISE` (0.4 m at Earth's gravity, scaled), kept between 0.6 and 2 s; about 0.72 s for notes 0.5 s apart at the default Gravity. The bar's ◀ ▶ stops, the inspector's Rest, `propose`, Build Entire Track, Fix and Auto place all use it. Inside a Zigzag or Staircase a shorter silence, 0.55 s or more (`REST_RAIL` in `patterns/fit-bar-pattern.ts`), is held by a Curved Rail fitted with the bars around it.

**Rest order.** What fills an empty rest follows `restOrder` (`building/rest-order.ts`) in Build Entire Track, and so in Next: a single Curved Rail, the plain Rail and the Switchback layout, then a Platform at the next note; the bar's dropdown lists the same kinds without the plain Rail (`restOffers`). Build Entire Track's whole decision for one rest is `fillRest`. With several marbles a gap piece should end within the pace limit: when no Switchback with the default turns does, its search tries turns 3.5 cm apart, up to 9 of them (`TIGHT_DROP`); when still nothing does, Build takes the gap piece that ends closest to the pace within 1 m (`OFF_PACE_REST`), and the rest carries a tip saying how far off it ends (`restPaceIssues`). Beyond 1 m the note goes to a Platform.

**The verdict** (`building/verdict.ts`): given a track before and after, which facts hold, with reasons in one list (`TVerdictReason`): notes on time or lost, struck twice, rolled on or passed through, touching, the next dot's room, band and pace. Facts count against what the run already had (`TKnownFaults`). It states facts and never chooses; a search's own rankings stay inside the search.

**`propose` and `acceptProposal`** (`building/propose.ts`): what would be placed and what would come of it, changing nothing. `propose(project, { marbleId, hitIds, kind, settings }, deps)` takes a kind: `step` (`BUILD_STEP`), which is Next, Build Entire Track's step at the note through `nextBuildStep` with everything before it held; or one a person or agent chooses: a piece type, a gap piece for the rest before a note, a Pattern kind from `PATTERNS`, `flip`, `remove`, `fix` or `movePattern`. A step answers what it chose (`step.kind`) and refuses what only changing earlier pieces would reach, which is Fix's or Rebuild From Here's to do. The answer is a status (`fits`, `problems`, `refused`, `buildUpTo`), the commands, the pieces, a verdict per note in plain words and what it would change.

`acceptProposal` gives the commands as one Undo and refuses a proposal unless the track is the very one it was made for: projects are immutable, so identity is exact. Deps are the worker calls in the app and the same requests in-thread in Node (`localProposeDeps`).

**The bar** (`track/bar.ts`, `BarCx.ts`, `FloatingBar.tsx`): what it offers is pure functions of the track and selection, Next (`step`) by default on an open note or rest. `BarCx` asks `propose` one kind at a time in three lanes, each on a line of its own (`TSearchRunOptions.line`): Next, the Patterns in the Pattern worker, and everything else in the assists workers. A newer search replaces only a waiting one of the same lane, so the dropdown's rows, cheapest first, never wait for Next. Choosing another kind stops Next's search. It keeps every answer per track, target and kind, so coming back to a note answers at once, drops stale answers and lands an accepted one as one Undo step, then goes to the next open stop after the notes it placed (`stopAfterAccept`).

**Build Entire Track** (`building/build-track.ts`) is the one implementation, used by `AssistCx.buildTrack` and Build Up to Here. It takes its runs and searches as deps (`TBuildTrackDeps`; `localBuildDeps` in Node). Projects are immutable, so a step's run is memoized and backing up returns to an earlier project and its hops. `accept` refuses an option with any reason from the verdict. `AssistCx` lands each step into the build's own undo group only while it is still the latest, so an edit made meanwhile is never taken in. Settings are `TBuildSettings` (`BUILD_DEFAULTS`), overridden by a marble's `build`.

- **Patterns and rests.** Where a stretch starts, `placePattern` asks a Zigzag, then a Staircase, through `checkPattern` (with no Width asked a Zigzag starts from the widest its fastest hop allows within the Tilt Limit, `widthForHops`), and takes the first that fits, keeps the marble within the tolerance of its line (`lineDistance`) and leaves the look-ahead buildable (`buildAhead`): one tolerance, not a ranking. Rests land as live Patterns (`restPattern`); a plain Rail and Platforms land ungrouped. It never turns a piece of a Zigzag or Staircase (`isInPattern`).
- **Budget.** One note searches at most 24 times (`NOTE_SEARCHES`) before the build backs up or leaves it: a solved note takes up to about 15, and one nothing solves took 51 to 74, most of a long song's time. It starts over with the releases moved only while what stopped the attempt lies in the song's first 40 s (`RESTART_REACH`); further in, a note nothing solves is left for Fix and the attempt goes on.
- **Releases.** First it checks them (`releaseFrame`, `building/release-frame.ts`): each marble whose first note is open falls from its release's column (`releaseColumn`) to that note, so a column outside the stage at the release's height can only give dots the verdict refuses (`outsideBand`). Then it places nothing, runs once and returns `refusal`, naming the marbles furthest apart against twice the stage's half width, or the release furthest out. A column with less room to the stage's edge than its marble's band half width is a risk, in `risks` and the report. The verdict's words for a dot out of frame end with the same fix (`outsideFrameFix`).
- **It is deterministic:** nothing reads the clock or randomness, the start-over budget counts steps, and piece IDs follow from hit IDs. The one exception only ever stops it: an attempt that goes 30 s without a note more than it has had and without backing up (`STALL_MS`) stops, keeps what it built and names the note and the last reason it failed (`TBuildOutcome.stall`, the notice and `lastBuild.stall`).

**Workers** (`building/simulation-client.ts`, `worker-protocol.ts`): one simulation worker for the live run, one assists worker for Build Entire Track and Fix, and a pool (`assist-pool.ts`, at most 6) for Auto place and gap searches. The pool reduces answers in the order asked, ties going to the first, so **the choice is the single-thread one whatever the pool size or timing**. A waiting request is replaced by a newer one of its kind. Results cross workers packed in a transferred `Float64Array` (`result-transfer.ts`).

**Problems:** `SimulationCx.$problems` is the one owner of the open project's problem list, read by the note summary, Layers, inspectors, the export sheet, the Camera track and agent replies. It is pending until the run matches the project and while Build Entire Track works; a drag keeps its last value. `checkRun` in `building/export-preflight.ts` is the check, which Build Entire Track, Fix and Patterns call on their trials. For the open project the problems worker (`building/problems.worker.ts`) finds the run's issues from the packed result, as on a 204 s song they took 400 ms on the main thread, and `checkRun` adds what Blender and the recordings say. Without a worker, in scripts and tests, `checkRun` does it all.

**Edits** (`building/edit-rule.ts`, `studio/SimulationCx.ts`). Bars are calm and hops stand alone, so an edit runs only what it reaches:

- **The next bar.** `answerEdit` walks the edited project over the stored chain. Where a marble lands off the next hand-over by more than 2 cm/s, the next bar takes it up: tilt and bounce are two numbers for a velocity's two, so a reflection gives the first try and a hop run or two measure friction. A bar the person changed is never the one to take it up.
- **Later hops** keep their stored runs and add the same shift to their `origin`; they run again only if something near them moved.
- **Two bars.** When a shift would leave the frame, run into something or the next bar can't reach, the first bar aims at the next bar's old spot and that bar restores the velocity. Nothing later moves.
- **A dragged dot.** The bar before it aims there and counts as the person's edit (`aimAtDot`); the dragged bar takes up the rest. A live Pattern moved on the wall fits its own pieces again from the new dot.
- **Release.** Past all that, `waitsFrom` names the hit from which the marble flies on for real. Later pieces wait at their hand-overs, reading `missed` for the first and `waiting` for the rest, so moving what's in the way or Undo brings every note back with nothing to solve. `reconnect` is Fix's first try.
- **Flow.** `SimulationCx` owns it, so an agent's edit goes through it too. Any change to the run's input asks `client.settle` in the trajectory worker, and the edit waits (`isSettling`, `AssistCx.isAnswering`) until the answer lands in its undo step. A drag asks at every move and its release lands the last answer when nothing changed meanwhile. Undo, redo, Revert and what Build Entire Track, Fix and Patterns land themselves (`landWorkedOut`) are left alone; they call the same rule on their trials.

## Blender bridge

The Rust host starts one Blender process per open project with the bundled worker, talking through a file mailbox: the host writes `{id, op, args}` to `.bridge/host-inbox/`, the worker answers `{id, ok, result | error}` and progress in `.bridge/outbox/`. The worker polls every 20 ms for 2 s after a request, then every 200 ms, so an idle Blender stays quiet and a camera drag stays quick.

| Operation | Purpose |
| --- | --- |
| `apply_scene` | Create or update holders, skins and keyframes from a scene description |
| `preview_frame` | Render an Eevee frame and an object ID pass at a time |
| `preview_clip` | Render an agent's clip of frames at the clip's cheaper tier |
| `render_film`, `cancel` | Start or cancel a film render in a separate Blender process |
| `encode_clip` | An agent's clip of preview frames as a silent MP4, with FFmpeg |
| `preview_render`, `preview_render_cancel` | Start, retarget or stop the background preview frames job |
| `inspect` | Report link states, detached objects and Blender-owned changes |
| `select_objects` | Select and frame `names` (Made in Blender) and `ids` (a body's skin, a Decor item, by selection key) in the open window |
| `copy_skin`, `open_file` | Make a Copy of a built-in skin as an asset (`skin_copy.py`); open a package `.blend` in a Blender window of its own |
| `run_agent_script` | Run `agent/scene.py` again without a sync (`apply_scene` runs it after every sync) |
| `save`, `shutdown` | Save `scene.blend` and close cleanly |

**Motion** moves as binary: the app writes sampled positions and rotations as Float32 arrays into `.cache/motion/`, and the worker writes F-curves with `foreach_set` at the render frame rate. Pieces in the scene description carry the resolved geometry from the simulation (`TResolvedPiece`), never raw transforms, with `hitTimes`, `contactTimes` and `musical`.

**Scene structure:** Blender's Outliner reads like the app's Layers (`outliner.py`). One collection, **MidiMarble**, holds what the app builds, with a collection per layer: **Track** (pieces; a Group's or Pattern's in a collection of its name), **Marbles** (marbles, Decor that moves with one, and **Struck Notes**), **Decor** (Decor on the wall; an Array's, a Scatter's or a Group's in a collection of its name), **Text** (Text on the wall), **Camera** (the film camera with the pool of light, Particles and Decor that moves with it) and **Studio** (the wall and the lights; the world is the Scene's). 

Beside it, **Made by Agent** holds what `agent/scene.py` made, and **Removed in MidiMarble**, hidden from renders, what was changed in Blender when its piece or layer went. Each collection is marked by a color tag and found by its `mm_collection` property, so a person may rename one.

A piece's or marble's holder has locked transforms and parents its skin. Decor that moves with a piece or the camera is its child, one level under it as in Layers; with a marble, which rolls, it copies the location and sits beside it. Code finds app objects by their tags (`mm_owner`, `mm_role`, `mm_id`) anywhere under MidiMarble and makes new ones in MidiMarble itself; after each apply `outliner.arrange` moves what the app tagged to its layer, never recreating it, so drivers, Triggers and node trees keep their sources.

Everything else is the person's: an object they add stays where they put it and is Made in Blender, in a layer's collection too. The worker never touches edited skins, custom skins or untagged objects; studio objects (wall, sun, world) are re-themed only while they hold what the app last wrote. A skin root carries a fingerprint of what the app built, so only unedited default skins are rebuilt. A `scene.blend` laid out differently isn't converted: delete it and the next sync builds it again.

**Worker modules** (`blender/mm_worker/`), each described in its docstrings:

- `themes.py`: the procedural themes `pegboard`, `neon` and `studio` (the reference look), with the Wall and Lights layers laid over them. Materials are shared and created once, so Blender edits to them survive. The app keeps the display colors Blender shares in `scene/display-colors.ts`: the marble contrast rule (`themeMarble`, `marble_look`), checked by `check_marble_look.py`, and Pegboard's toy palette color for each piece (`toyColor`, sent in the scene description), so Track, Film's app look and Blender's Pegboard agree.
- `skins.py`, `skin_materials.py`, `skin_catalog.py`: built-in skins, dispatched on the skin's name, never the theme. `skin_catalog.json` lists every skin per element and each theme's part; the app imports the same file, and `resolveSkinLook` and `resolve_look` agree on `blender/tests/skin_look_cases.json`. **Every skin keeps the collider's top face as its contact surface**, and a marble skin is a sphere of the marble's radius. A Zigzag's column pairs (`scene/column-skins.ts`) are written into the description, so Blender and the app agree.
- `assets.py`: library skins, appended (not linked) so everything the scene renders stays inside `scene.blend`, fitted by the manifest's `fittedParams`: per axis under Stretch, evenly by the smallest ratio under Keep Proportions (`fit_scale`), the contact face kept either way.
- **Shared meshes:** bodies whose skin builds the same within one apply (`skins.shared_spec`, keyed by `skin_key` and a gift's paper) share mesh data, as Blender's linked duplicates do; a library skin's copies already share theirs, and its property materials are one copy per set of values. Reactions stay per object: drivers read each object's own holder's Triggers, and materials read the object's `mm_flash` and `mm_lit` through the Attribute node's Object type. On 300 platforms the first apply took 0.17 s instead of 1.17 s, with 6 meshes instead of 602. An edit in Blender to a shared mesh shows on every body sharing it, which then reads as edited.
- **Decor that moves with something** (`decor.attach_followers`, after the holders and camera are written): parented to a piece's holder or the camera with its offset as its local transform, or, on a marble, a Copy Location constraint (`MM moves with`) with the offset. Back on the wall it is let go.
- **Reactions** (a skin's On Hit, `skins.py`): drivers on the skin's objects read the holder's Triggers (below) as simple expressions, so they run without Python auto-execution, and never touch holders. Their settings and defaults are `skin_catalog.json`'s `onHit`, read by the app and the worker.
  - **Press, Wobble** (platforms): `amount*exp(-s/τ)`, `s` the holder's `Hit · since`. A theme's own flash and a library skin's Flash drive `mm_flash` the same way.
  - **Light Up:** the object's `mm_lit` is `glow*(c > 0.5)*(min(s/fadeIn, 1) if c < 1.5 else 1)`, `c` the holder's `Hit · count`, so it rises once and stays. With Until: Next Marker it is `glow*(s < min(m0, m1…))*min(s/fadeIn, 1)`, each `m` a Marker's `since` on the Scene, so a hit older than the last Marker is dark again. It lights the part that takes the hit, or the whole of a skin without one; on a library skin, its `glow` parts (`MM_REACT_*`, `assets.add_part_reaction`) through the same `add_lit` and lit materials.
  - **How a lit piece looks:** its materials are copies named `… lit` (`skin_materials.lit_ready`). Lit, a material turns to its light's color and gives it off, so it never bleaches on a pale wall: the hue of its own Base Color, or the object's `mm_lit_color` where `mm_lit_tint` is 1, at full brightness and more saturated, mixed into the Base Color by `mm_lit` and given off by `mm_lit` × `mm_lit_gain`, more along the edges that turn from the camera. `mm_lit_gain` is the theme's `shine` (`themes.py`, `reactions`) times 2^−exposure, so the light looks the same as the film's Exposure moves. The values are the object's, so bodies sharing a mesh light on their own.
  - **Flash** (`glow`): the same light through `mm_lit`, `FLASH_GLOW*strength*exp(-s/τ)`, τ its Decay / 5, so it is gone after its Decay.
  - **Squash**, a marble's, built-in marble skins only: a Geometry Nodes modifier (`MM squash`, one shared group) flattens the mesh along the world's up about its lowest point and widens it, in the upright frame whatever the holder's roll. Its Amount is driven: `strength*exp(-s/τ)*cos(ω·s)`, a squash that springs back through one stretch, less a small stretch over the last moments of `Hit · until`. A modifier input is `modifiers[…].properties.inputs.<id>.value` since Blender 5.2 and `modifiers[…]["<id>"]` before (`modifier_input_path`).
- **Reacting Decor** (`scene/decor-reactions.ts`, `decor.py`, `decor_effects.py`): the app resolves each item's reaction into the scene description, so the worker only draws it.
  - **Pulse** (any item with `reactsTo`): drivers on its `delta_scale`, `1 + amount*exp(-s/τ)`, `s` the `Hit · since` of the holder it names or a Marker's `since` on the Scene.
  - **Burst** (`decor:burst`): the app picks its events, every `every`th struck note of each marble from `triggers.events` or each marble's place at a Marker (`burstEvents`). The worker makes `count` points per event with `time`, `mm_velocity`, `mm_size`, `mm_life` and `mm_color`, seeded by the item's id, and one shared group (`MM · burst`) places each from its age alone, `Scene Time − time`, under drag and gravity, shrinking to nothing: no simulation, no cache, the same picture on any frame. A spark is near half a marble's radius at Size 1 and gives off its color at full brightness.
  - **Color Wash** (`decor:color-wash`): a sun without shadows, its `energy` keyed from the item's In and Out with its Fade, times 2^−exposure and the theme's `wash` (Neon's dark wall takes three times as much).
- **Contact frames:** the worker inserts an exact contact sample per hit and warps time locally so each hit lands on a frame, shifting at most half a frame; Triggers snap to the same grid (`contactGrid`).
- `triggers.py`: writes the Triggers, below.
- `agent_script.py`: **the agent's Blender script**, `agent/scene.py`, run after every `apply_scene` with `bpy` and `mm` (the guide's contract). It builds into a fresh collection that replaces **Made by Agent** only when the run succeeds, so a failed run keeps the last good result; what it made (tagged `mm_agent`) goes before the next. A `Guard` snapshots each app object (placement, parent, collections, visibility, data, materials, modifiers, constraints, drivers, keys, custom properties), a fingerprint of every material, mesh and world that isn't the script's, and the settings of the Scene and the screen's scene (frame range, size, engine, view settings, camera, world, compositor, timeline markers); a change fails the run with the list, objects and scenes are put back, and the sync is applied again with the holders it touched relinked. A changed material, mesh or world can't be put back. Drivers it made must be simple expressions. An AST check refuses subprocess, sockets, `eval`, opening, writing or deleting files, the save, open and quit operators, and `bpy.app.handlers`, `timers` and `driver_namespace` first, following a name through an import alias or a plain assignment; Blender has no sandbox, so this catches likely mistakes and nothing more. The report, `agentScript` in `apply_scene`'s answer (`TAgentScriptReport`), is `FilmCx.$agentScript`, which `get_state.agentScript` and `blender.runScript` (a forced sync) return. Data the script edits in place, such as a shared mesh's vertices or a material's nodes, isn't watched.
- `skin_copy.py`: **Make a Copy** of a built-in skin: the body's skin objects in the asset frame, without per-body drivers, offsets and Trigger copies, the reacting part named `MM_REACT_<part>`, written with `bpy.data.libraries.write` to `.cache/skin-copy/<id>/asset.blend`; `FilmLibraryCx.makeSkinCopy` adds it with `library.addAsset` (`origin: 'copy'`) and a manifest fitted to that body (`film/blender-round-trip.ts`). A Pack asset's copy is its folder with the manifest renamed and its `pack` dropped. `open_file` starts Blender on a skin's `asset.blend`; `FilmCx` syncs on the window's next focus, and the template's changed stamp rebuilds every unedited skin made from it.
- `walltext.py`, `screen.py`, `decor.py`, `decor_effects.py`, `camera.py`: Text, the screen scene and how it is laid over film frames, Decor and its Pulse, Particles hung from the baked camera with the Burst and the Color Wash, and the follow camera
- Bloom uses `scene.compositing_node_group`, new in Blender 5.0, which is why the app needs Blender 5.0 or later.

**The worker needs an empty start scene:** a scene that already has a World keeps it, so the theme's fill light doesn't apply.

### Triggers

The film's timing as keyed custom properties any property, material or Geometry Nodes tree can read without Python. **The app computes every key** (`scene/triggers.ts`, `sceneTriggers`, in the description's `triggers`), so the app's look can use the same values; the worker only writes them with `foreach_set`, on every sync, onto objects that stay the same, so drivers a person or agent made keep working.

| Where | Names | Read with |
| --- | --- | --- |
| Each piece's and marble's holder, copied onto its skin's objects by a `v` driver from the holder (a skin changed in Blender keeps what it has) | `Hit · pulse`, `Hit · since`, `Hit · until`, `Hit · count`, and `Hit · velocity`, `Hit · pitch` where its hits have them | a driver's Single Property of the object; the skin's own material's Attribute node, type Object |
| The Scene, per Marker | `Marker · <name> · pulse`, `since`, `until`, `on`, `progress` | an Attribute node, type View Layer, in any material; a driver's Single Property of the Scene |
| The Scene, while a song has a tempo | `Bar · pulse`, `since`, `until`, `count`, `progress` | the same |

- A piece's events are the notes it sounds, a scenery piece's its contact starts (merged within `CONTACT_MERGE`), a marble's the notes it strikes, a Marker's its frame, from it to the next Marker or the film's end; Every Bar runs on the tempo's grid from the song's 0 over what it plays. There is no grid of beats: a Beat is a note without a pitch.
- `pulse` is 1 on the event's frame, decaying as `exp(-t/0.05)` and 0 after 0.25 s (`HIT_DECAY`); `since` is seconds since the last event and `until` to the next, 1000 (`NEVER`) before the first or after the last, so every decay reads 0 there; `count` and the last event's `velocity` and `pitch` step (constant keys); `on` is 1 from a Marker's frame to the next's, `progress` 0 to 1 over that span, over each bar for `Bar`. A jump takes 0.02 frames, as Blender takes keys closer than 0.01 frames for one.
- Names are what a person reads in Custom Properties. A Marker's name loses `"`, `\`, `[` and `]`, fits Blender's 63 bytes, and a second "Drop" reads "Drop 2" (`markerNames`). A removed or renamed Marker's properties go.
- Each Marker is also a Blender timeline marker of its name on its frame, made again each sync; markers a person adds stay. The Scene's keys go in its own action, or the person's when there is one, touching only the Triggers' paths.
- **Struck Notes**, in Marbles, found by its `mm_role` and never rendered: a point per struck note at the marble, with `time`, `pitch` (-1 without), `velocity`, `marble` and `piece` (indexes in the description, -1 without), rebuilt in place for Geometry Nodes effects that work from each point's age, `Scene Time − time`, with no simulation cache.
- **Every app-made driver is a simple expression**, which Blender runs without Python: `apply_scene` reports any that isn't in `triggers.slowDrivers`, and `check_triggers.py` fails on one.
- Hooking one up in Blender: right-click a Trigger in Object or Scene Properties › Custom Properties › **Copy As New Driver**, then right-click the property to drive › **Paste Driver**, and type the shape, such as `exp(-var/0.1)`, or reshape the driver's curve in the Drivers editor; in a material, an Attribute node named `Hit · since` (Object) or `Marker · Drop · on` (View Layer) into Math nodes.

### Camera

With `TSceneDescription.camera` the worker bakes a follow camera in `camera.py`; `camera/follow-camera.ts` is the TypeScript port for Film's app look and Track's Camera view, and `pnpm camera:check` compares them. It follows the weighted center of the marbles in flight, leads by `lead` seconds and smooths with a zero-phase critically damped filter, pulling along where a marble nears the frame edge. New projects' values are `DEFAULT_CAMERA_*` in `project/create-project.ts`. A camera edited in Blender is taken over: `apply_scene` reports `camera: 'takenOver'` and the app turns Follow Marbles off.

It stands `distance` away at the film's `tilt` (the description's `pitch`), at the right of the run at `SIDE_ANGLE` 95° unless the project sets a Turn, through a 30 mm lens (`CAMERA_LENS`); with Sway it leans up to 30° (`ROLL_LEAN` at Turn 225°, scaled by twice the Turn in `lean_roll`) so a run down the wall reads as a diagonal. Several marbles widen the distance; a group always fits. The zoom's smoothing holds its ends rather than extending them, so a step in what the group needs on the first frames can't pull the opening seconds in. The held ending (`holdAfter`, `holdBowl` with `heldBowls` in `scene-builder.ts`) eases to the last stretch or half way to the catching Bowls (`BOWL_FRAME`).

### Film render

`render_film {preset, engine?, outputPath, audioPath?, jobId?, from?, to?}` saves a copy of the live scene to `renders/.jobs/<jobId>/scene.blend` and renders it in a background Blender (`blender/render_job.py`), so the live worker stays responsive. `draft` is 720p 30 fps in Eevee at 8 samples, the background preview frames' samples, and `final` 1080p 30 fps at 32, by the short side: the same look, so Draft shows glow, Bloom, mist and reactions. Where every output frame falls on a whole scene frame, the job renders runs of 8 as one animation render, which keeps the render scene between frames. Costs are in [references.md](references.md), Render time.

**Shadows.** Nothing casts a shadow that the camera doesn't see or whose Shadow visibility is off (`no_unseen_shadows`): the wall only receives them. Shadow is set where an object is built, so previews, Draft and Final agree: the app turns it off for Particles and for **see-through Decor**, each part of a Decor asset whose every material is see-through (`decor.write_shadow`, `assets.is_see_through`: Render Method Blended, or a fixed share of light let through by a Principled BSDF's Alpha or a Transparent BSDF mixed in by a constant; transparency a texture drives under Dithered is a cutout and stays solid). Such mist, fog cards, halos and glows would otherwise re-render the sun's shadow maps every sample for a tint no one sees: on Bad Times, 12 fog cards took a Draft frame from 0.28 to 1.43 s. The app writes it while the part holds what it last wrote, so Shadow turned back on in Blender stays. Skins and solid Decor keep their shadows, and a glass marble, drawn Blended, casts its shadow.

**Output and cancel.** Frames are muxed with the soundtrack into H.264 and AAC with FFmpeg, or Blender's own encoder when no binary is found. Progress and the answer go to `.bridge/outbox/<jobId>*.json`, read with `blender_job_poll`. `cancel` writes the job's cancel flag and sends one SIGINT: the render stops at its next sample and the job answers CANCELED with its frames dropped, within about a second; a job still running 2 s later is stopped.

`renderFilm` (`src/modules/blender/render-film.ts`) writes `renders/soundtrack.wav` from `renderProjectAudio` and copies the finished film out with `copy_file_out`. `from` and `to` (`TFilmRange`, `scene/film-range.ts`) render a stretch: the frames the whole film shows there (`film_range` in `render.py`), screen Text timed from its first frame, and the soundtrack cut to it, normalized as the whole film's.

**The estimate** (`estimateExport`, `scene/export-estimate.ts`) is the frame count times a time per frame. The last film of each quality on this Mac grounds it (`FilmExportCx.$measured`, kept only from renders of 90 frames or more), with the background frames' pace when it rendered (`LivePreviewCx.$pace`); the scene's pace now against that one scales it, so fog or many Decor items count (`basis: 'scene'`). Without a pace it is the last render scaled by pixels, and without a render the playhead still scaled to the film. While a film renders, `exportTimeLeft` counts the estimate down until `STEADY_FRAMES` are done, then follows the render's own pace, the one source the sheet, the title bar and `export.status` read.

### Background preview frames

`blender/mm_worker/live_preview.py` and `blender/preview_job.py` (whose docstrings describe the job), `film/LivePreviewCx.ts`, `live-preview.ts`. After each scene sync `FilmCx` names the scene with `sceneSignature` (FNV-1a over the description and motion files, plus a counter for applies the description doesn't show) and starts `preview_render`: a background Blender renders 360 px Eevee frames into `.cache/preview-frames/<signature>/` at low priority, about 260 ms a frame. **The app owns the order** (`previewFrameOrder`, the playhead and 3 s ahead first) and `LivePreviewCx.pauseForWork` pauses the job on every press, drag, key, scrub, edit and playback, resuming 1.5 s after from where the playhead rests; it never renders during playback.

**Invalidation is the simplest correct rule:** any scene change is a new signature and folder, so no frame of an older scene ever shows; Undo returns to a folder still there, and the newest 3 are kept.

**An agent's clip** (`preview_clip`, `FilmCx.renderClip`): the clip's frames (`clipPlan`, `film/clip-sheet.ts`, at most 30) render in the live worker (`preview.preview_clip`), where the scene and its shaders already are, as one animation render, while `LivePreviewCx.hold` keeps a new background job from starting. They are the film's look at a cheaper tier: Eevee at 4 samples without ray tracing and fast GI, 360 px wide, with Text laid over; Eevee's time goes by samples, the sun's soft shadow re-rendering its shadow maps for each, far more than by pixels. Blender's viewport render would be cheaper still, but background Blender has no OpenGL context for it. On Bad Times a 3 s clip, 23 frames, takes 2.6 s, where it took 34 s through the background job with its fog casting shadows. The frames go to `.cache/clip-frames/` (the newest 3 clips kept), are drawn into a contact sheet with their times (`renderContactSheet`, from fetched blobs so the canvas isn't tainted) and written to `agent/clips/` as JPEG, which the host sends as `image/jpeg`, beside an MP4 from `encode_clip`.

### The screen

Text on the screen is Blender's version of Unity's Screen Space - Overlay canvas (`screen.py`): a second scene, **Text on the Screen**, with an orthographic camera, no depth of field, no world and no lights, holding ordinary Text objects where their style puts them. The film renders without it. Whenever a film frame is written (a still, a preview frame, or a Draft or Final frame) and a Text shows at that time, `screen.lay_over` renders the screen scene on top: its compositor reads the finished frame from its file, lays the Texts over it with an Alpha Over and writes it back as the same kind of file. So depth of field, Bloom and light never reach a Text, and a preview frame, a Draft and a Final show it alike. FFmpeg draws nothing; it joins the frames and the soundtrack.

A Text has exactly the color a person picked (ΔE2000 0.00 on the letters' fill, asserted by `blender:film`), because the screen scene has the Standard view transform and meets the film as a finished picture; through the film's own AgX view transform strong bright colors can't come out right. The film's own pixels come back unchanged.

The screen renders in Eevee at 16 samples whatever the film's engine; a Final frame with a Text takes about 0.13 s more, and a frame where no Text shows costs nothing. Blender renders a second scene at the time of the scene in the window, so `lay_over` gives the film scene the frame's time. A Text's outline, shadow and plate are children sharing its letters (a Geometry Nodes stroke and box), so editing the Text in Blender keeps them. A compositor a person made for the film stays theirs, and the screen is laid over what it gives.

### Two looks

The app's look is one renderer: `canvas/TrackRenderer.ts` filled by `canvas/app-look.ts` (`AppLookScene`: `trackWall`, `trackPieceColors`, path meshes, marbles in their label color, Solid light), used by Track's 3D and Camera views (`track/Track3DCx.ts`) and Film's preview in the app's look (`film/AppLookPreviewCx.ts`). There it adds only Film's layers: Text on the wall and on the screen, Decor in one neutral color (`AppLookDecorShape.tsx`), snow (`AppLookEffects.tsx`) and Made in Blender outlines. Blender's look is the background frames and stills.

`FilmView` always draws the app's look (`AppLookPreview`) and lays Blender's pictures over it as its cover, chosen by `filmPreviewCover` (`film/live-preview.ts`): `LivePreviewFrame`, the background frames following `$playhead` outside React, and above it Blender's still while the playhead rests, kept mounted while hidden so it is decoded when it shows. The overlays (`SelectionOverlay`, `HitboxOverlay`) lie above the cover and `DecorGhost` above the view, so they read the same over either look. While the still shows, clicks, the context menu and drops pick through its object ID pass (`FilmCx.pick`), and a Decor drag hits the Decor on the wall (`decorAtWall`); otherwise they pick through the app's look. A camera drag (`camera-orbit.ts`) re-bakes the Draft's camera on each move with no history or sync; release makes the one edit.

A tile dragged out of Film's Insert or a skin picker follows the pointer (`use-film-drag.ts`, `FilmDragCx`), as Track's Insert does, rather than the web's drag and drop: the Mac app's window takes those drags for files from Finder (`use-song-drop.ts`) and never hands them to the page. The previews register as drop targets; a release over one places Decor at that point or skins the piece under it (`filmDropAction`), and `DecorGhost` follows `FilmDragCx.$ghost`.

## MCP

`midimarble mcp` is the app binary as a local stdio MCP server (`src-tauri/src/modules/mcp`). `main.rs` branches before Tauri starts, so there is no window and no second app. JSON-RPC is hand-written (`protocol.rs`), newline-delimited, stdout only protocol. The process answers `initialize`, `tools/list` and `get_guide` itself (the guides in `mcp/guides/` are built into the binary) and forwards every other tool, one connection per call, over a Unix socket to the running app.

- **Socket:** `~/Library/Caches/MidiMarble/mcp-<binary>[-debug].sock`, from the binary's name, so a bundled app and a debug build don't meet. Folder 0700, socket 0600, no network port. `MM_MCP_SOCKET` overrides it for tests. **Enable MCP** (`mcp.json`) is on by default: the socket exists only while the app is open and only this user can reach it, and every edit shows with Undo, so connecting needs no setup.
- **Bridge:** a connection thread emits `McpRequestEvent` and waits on `mcp_respond`; `McpCx` runs calls one at a time through `runTool` (`src/modules/mcp/mcp-tools.ts`). The host logs each call to `agent/runs/mcp-<session>.jsonl`, the benchmark record.
- **Edits:** `StudioCx.runAgentStep` folds a call into one undo group "Agent: …". Each reply waits for the run to match the project (at most 8 s) and carries the problems from `$problems`. A held pointer or an open alert makes an edit wait 2 s, then say busy.
- **Seven tools:** `get_guide`, `get_state`, `list_commands` (the one live list of what can run now, with what each needs, and every skin by part: `namedSkins` from the catalog, hidden Pack skins such as Gift, and the project's library), `run_command`, `preview_frame` and `preview_clip` (each returns an image and carries its arguments in `tools/list`) and `add_asset` (its manifest check fails in detail). A new command needs no new tool: songs, playback, references and export are `run_command` ids (`file.importMidi`, `play.range`, `agent.setReferences`, `file.export`, `blender.runScript`), the agents-only ones listed beside `project.execute` in `list_commands`. Connect and its kin are `PERSON_COMMANDS`.
- **`project.execute`** takes project commands plus the expansions in `mcp/project-commands.ts` (`placePiece`, `applyPattern` through `checkPattern` with `dryRun`, and others), each checked strictly: an unknown field shows the command's shape, ids and values must exist, and a call that changes nothing answers `changed: false`.
- **State:** `get_state({ only })` answers with the named sections, `pieces` and `decorItems` among them, which the whole state leaves out; `marbleId`, `from`, `to`, `offset` and `limit` page the hits (`mcp-state.ts`). `get_state`, `build.status`, `export.status` and `build.stop` are answered outside the front end's queue, so they work during a long call.
- **Long calls:** `file.export` takes `quality` and a stretch's `from` and `to`, refuses while a film exports, and answers within 15 s with `exportStatus`, the estimate included; `export.status` answers the same for the person's export or an agent's. `build.status` reads `AssistCx.$building` and `$lastBuild`, the state the progress notice shows; `build.track` and `build.rebuildFrom` answer after 4 minutes at the latest with that status, under the host's 5-minute `TOOL_TIMEOUT`, while the build and its Undo step go on. `build.stop` stops only an agent's own build. `build.next` is the person's; an agent uses `build.propose` and `build.accept`.
- **Connect** (`connect.rs`) finds `claude` or `codex` in fixed install locations, the Claude desktop app's bundled copy, then the login shell, as a GUI app's PATH reaches none, and runs the tool's own `mcp add … -- <binary> mcp`. MidiMarble reads `~/.claude.json` and `~/.codex/config.toml` read-only; only the tools write them.
- **Presence:** an initialized client holds one more socket connection open for its life (`keep_presence`, `ConnectedClients`). Stop bumps `stopEpoch`: a waiting call doesn't edit, a queued one is refused, and calls within 1.5 s after are refused too, since they were sent before the agent could know.
- **Rules for agents** travel in `initialize`'s `instructions` (`protocol.rs`): `get_guide` first, own files in the project's `agent/` folder, the film only through the tools.

## Split into Parts

A recording into Vocals, Drums, Bass, Guitar, Piano and Other with each part's notes (ux.md, Songs and notes), an action on the song as Logic's Stem Splitter is on a region: Meta's Demucs (`htdemucs_6s`) splits and Spotify's Basic Pitch finds the notes, both on **ONNX Runtime** on the CPU, in Rust (`src-tauri/src/modules/parts/`). No Python runs for the person.

- **The split helper** is the app binary run as `<binary> split --input … --out … --models … --runtime … --basic-pitch …`, branching in `main.rs` before Tauri starts, as `mcp` does, so the bundle holds no second binary. It is a process of its own so Stop ends it at once and hands back all its memory (about 2.6 GB at its peak), ONNX Runtime never loads into the app, and a crash in native code can't take the window with it. It runs at nice 10 on half the Mac's cores, 2 to 4 (`runtime::threads`), one split at a time (`job.rs`). It prints one JSON line per step, `{"phase":"download"|"split"|"notes",…}`, then `done` or `{"phase":"error","kind","message"}`; the host keeps the latest for `parts_split_poll`, and `parts_split_stop` kills it.
- **Split** (`split.rs`): get the splitter; decode the recording with `symphonia` (WAV, MP3, AAC or ALAC in MP4 and M4A, a video's sound, FLAC, Ogg, AIFF; gapless, so an MP3's encoder delay is cut); resample to 44.1 kHz stereo (`audio.rs`, a Kaiser-windowed sinc); split as `demucs` 4.1's `apply_model(shifts=0, split=True, overlap=0.25)` does, in 7.8 s segments blended with its triangular weights, the song normalized first and put back after (`demucs.rs`).
- **Notes**, per part: its level against the mix (under −35 dB is silent, and kept nowhere), its sound as an M4A (`encode.rs`), Basic Pitch at 22.05 kHz with `predict`'s defaults and its note decoding ported from `note_creation.py` (`basic_pitch.rs`), then the cleanup (`cleanup.rs`: notes starting within 60 ms are one strike, the top note kept, the bottom one for Bass, notes under amplitude 0.25 or more than an octave from the part's median dropped); the drums' hits are librosa's `onset_detect` with its defaults (`onsets.rs`). Last it writes `parts.json` whole, so a folder with one holds a finished split.
- **The graph.** The splitter is `HTDemucs.forward` between its spectrogram and its mask, exported by `scripts/splitter/export_onnx.py`; the host does the spectrogram, mask and inverse (`stft.rs` matches `torch.stft` and `torch.istft` with `center`, reflect padding, a periodic Hann window and `normalized`). Weights are float16 behind casts ONNX Runtime folds at load, so it runs at float32 from a 60 MB file: the app's parts of the Jingle Bells render are 60 to 66 dB from PyTorch's own. Sessions are CPU only: `ort`'s default device policy adds Core ML on macOS, where Demucs comes out as NaN. Memory patterns are off, which took the peak from 4.7 to 2.6 GB.
- **ONNX Runtime** is Microsoft's official macOS arm64 release 1.31.1, loaded at run time by `ort` 2.0's `load-dynamic`, so a Cargo build downloads and links nothing. `scripts/splitter/fetch-onnxruntime.sh` puts the library, checked by its SHA-256, at `src-tauri/resources/onnxruntime/libonnxruntime.dylib` (ignored by git; its licence and notices beside it are committed), `tauri build` runs it first (`beforeBuildCommand`), and the bundle carries it in `Contents/Frameworks` (`bundle.macOS.frameworks`), where `tauri-build` also copies it beside a debug binary. Until it is fetched, `build.rs` leaves an empty stand-in so every other build and test works, and a split says the engine is missing. Intel Macs have no build of it here.
- **Models.** Basic Pitch (`resources/basic-pitch/nmp.onnx`, 230 KB, Apache-2.0, with its licence and notice) ships in the app; `resources/ATTRIBUTION.txt` names all three and ships too. The splitter, `htdemucs_6s.onnx` (59 965 825 bytes, SHA-256 `0fdda2d7a9861f2445e779d3a31ab5cb5e15e362974604a75019342bdbe029fa`), is downloaded on the first split into `models/` in the app's support folder (`model.rs`), through a `.part` file that becomes the model only once its hash matches; a wrong file is thrown away. Its address is `SPLITTER_URL`, or `MIDIMARBLE_SPLITTER_URL`, which also takes a `file://` path. `MIDIMARBLE_MODELS` and `MIDIMARBLE_ONNXRUNTIME` point a split elsewhere for tests.
- **Where parts go:** `audio/parts/<first 16 hex of the recording's SHA-256>/` in the package: an M4A per part the recording has and `parts.json`, saved with the project as its songs are (`.cache` would be lost on Save As), so reopening never splits again, and a recording split before by the same splitter answers from there at once. Remove Parts and Delete Song leave the files, as Delete Song leaves its recording, so Undo plays them again. The helper's log is `.cache/parts/<same hex>.log`.
- **Format:** AAC-LC at 160 kbit/s stereo in M4A, by macOS's own encoder through `/usr/bin/afconvert` (`encode.rs`), so the app ships no encoder. A part takes about 1.1 MB a minute: six parts of a 3-minute song come to about 20 MB. WebKit's and Chrome's decoders and `symphonia` read it; the file's `iTunSMPB` names the encoder's 2112 samples of lead-in, which WebKit and Chrome leave out, so a part decodes to the recording's length and in step with it (0.1 ms off in Chrome). `symphonia` keeps the lead-in, which nothing in the app decodes it for.
- **Front end:** `SourcesCx.splitSong` starts the job for a song (`parts_split_start` with the recording's file in the package), one at a time (`$split`), polls it every 250 ms, pauses Film's background render on each poll, shows the progress notice with Stop and estimates the time left with `createEstimate`. Done, `splitSongCommands` (`music/split-parts.ts`) lands the song's `parts` with their notes as one undo step. `givePartMarble` (notes before 0 left out), `removeParts` and `loadPartPeaks` (the lanes' waveforms) sit beside it; the lanes are `studio/timeline/PartLane.tsx`. Agents' `get_state` lists each part's `notes`, `taken` and `takenBy`, and agents run the same through `song.splitParts`, `song.giveMarble` and `song.removeParts`, which wait for the split.

**Release blockers,** both to settle before a public or paid release:

1. **The splitter's licence.** Demucs's code is MIT, but its author says the weights' licence "is not clear"; the 6-part weights are likely CC BY-NC. Fine for this private experiment; a release needs a licence for the weights, or another splitter.
2. **Hosting the splitter.** `SPLITTER_URL` is unset, so a fresh Mac can't download it and says "Can't download the splitter". Before release the owner hosts `htdemucs_6s.onnx` (made by `scripts/splitter/export_onnx.py`, the hash above) somewhere official and sets `SPLITTER_URL`. On this Mac it sits in the development and release apps' `models/`, put there by the helper from a `file://` address.

## Package

```txt
Song.marble/
├── project.json   # versjon `marble-project@<n>`
├── scene.blend
├── audio/         # imported sources, and split recordings' parts in parts/<hash>/
├── assets/        # project library items
├── agent/         # AGENTS.md, references/, notes/, scratch/ and runs/ (both left out of Save As)
├── renders/       # previews and exports
├── .cache/        # motion, waveforms, silhouettes, split logs; regenerable, left out of packages
└── .bridge/       # runtime mailbox
```

The package is a registered macOS document package and every stored path is package-relative. The `agent/` folder (`agents/folder.rs`) is created on first agent use; Films and Packs leave it out. A library item is `<item-id>/` with `manifest.json` (`marble-asset@<n>`: role, piece type, fitted parameters, contact surface, reactions, optional skin `properties`), `asset.blend` with packed textures, `thumbnail.png` and `silhouette.glb`.

**Packs** are `.marblepack` folders: `pack.json` (`marble-pack@1`), an optional `AGENTS.md` (look notes for agents; an imported Pack's reach them as `notesFromPack` with its author, cut at 4,000 characters, and the app's own as `notes`, `library/pack-notes.ts`) and `references/` stills, `themes/<id>.json`, `assets/<id>/` and an optional picture. Packs hold themes, skins and Decor only, nothing with a hitbox; `pack.rs` validates ids and refuses symlinks. Imported Packs and the ones New Pack… makes live in the app's support folder (`Packs/`); a made one carries `isOwn: true` in its `pack.json`, which Import drops, and only such a Pack takes `add_to_pack`, `remove_from_pack`, `rename_pack_theme` and `set_pack_notes`. `scene/packs.ts` decides what goes in (`packAdditions`, `ownLookItemIds`). A project copies only what it uses, each copy recording its origin (`SPackOrigin`) so another Mac still names the Pack.

**Built-in Packs:** Starter, Studio, Neon and Christmas (`packs/`) are always there: `BUNDLED_PACKS` in `scene/pack-data.ts` reads their manifests at build time and `library/pack-notes.ts` their `AGENTS.md`. Their themes, skins and Decor carry a `source` (`theme:studio`, `platform:gold`, `decor:star`) the app and the worker draw, so they always render, and `bundledPackOf` knows each one's Pack. The bundled skins are built by the worker, with previews from `blender/tests/render_previews.py`.

**Import Pack…** copies a Pack to `Packs/` in the app's support folder for every project on this Mac and changes nothing open; `pack.rs` refuses the built-in IDs (`BUILT_IN_PACK_IDS`). `packsOnThisMac` in `library-client.ts` (`withBuiltInPacks`: Starter, then the rest by name) is the list Themes, Insert and the pickers read. In the browser development surface the library has the built-in Packs and can't import or remove one.

**Themes' stills** come from the film's own worker: `FilmCx.renderThemeStills` applies each theme's scene in the render queue, renders a small preview frame at the playhead, then syncs the film's own scene back, holding the background job (`LivePreviewCx.hold`) meanwhile so it never copies another theme's scene under the film's signature. They are kept by theme for the project and time they were made from.

## Menu bar

The host builds the macOS menu bar (`src-tauri/src/app/menu.rs`). Once mounted, the front end (`studio/native-menu.ts`) sends the menus laid out from the command registry (`studio/menu-bar.ts`) with `menu_set_bar` and later state changes with `menu_update_items`, diffed and batched. A chosen item emits `menu-command-event` with its id and the front end runs it through the registry. Cut, Copy, Paste, the app and Window menus are AppKit's own. WebKit hands ⌘ keys to the page first; the studio's handler runs the command and prevents the default, so the menu never runs it twice.

Save As… copies a package with `copy_project`, leaving out Blender's mailbox, caches, agents' scratch and runs, render jobs in progress and unfinished films (`NOT_SAVED_AS` in `package/store.rs`); finished films come along.

## Code layout

```txt
apps/midimarble/
├── src/
│   ├── routes/
│   ├── environment/        # configs, generated host bindings
│   ├── components/         # shared UI
│   └── modules/
│       ├── project/        # 1: schema, commands, history, selection keys
│       ├── simulation/     # 2, the engine: Rapier worlds, hops, pieces, results
│       ├── music/          # 2: MIDI and audio import, onsets, waveform, sampler
│       ├── scene/          # 3: scene description and builder, themes, skins, Decor, Text on the screen, packs data, stage band
│       ├── camera/         # 4: follow camera (TypeScript port), framing
│       ├── building/       # 5, the builder: Auto place, gap pieces, Build Entire Track, Fix, Patterns, edit rule, bands, workers, preflight and problems
│       ├── library/        # 6: library client
│       ├── blender/        # 6: bridge client, film render
│       ├── canvas/         # 7: Three renderer, shared piece shapes, Insert popover
│       ├── track/          # 8: Track workspace: TrackCx, canvas, bar, Patterns' UI, inspectors
│       ├── film/           # 8: Film workspace: FilmCx, previews, Packs, export sheet
│       ├── studio/         # 9: window: Layers, inspector, timeline, commands, menus, notices
│       ├── mcp/            # 9: tools, project commands, presence
│       └── start/          # 9: start window and examples; the only module the start bundle holds
├── src-tauri/src/          # app/, environment/, modules/ (agents, blender, library, mcp, package, parts)
├── src-tauri/resources/    # Basic Pitch; ONNX Runtime once fetched
├── scripts/splitter/       # the splitter's export, ONNX Runtime's fetch, the split test clip's render
├── blender/                # bundled Python worker and headless checks
├── examples/               # the start window's examples and their song files
├── fixtures/               # test projects
├── packs/                  # bundled Packs
└── docs/
```

### Layers and lint

`eslint.config.js` holds the module layers, lowest first, and `pnpm lint` enforces them. The shared config makes every rule a warning; these are errors:

| Rule | What it refuses |
| --- | --- |
| **Layers** (`LAYERS`) | A module importing a higher layer or another module of its own layer. Layers: 1 `project`; 2 `simulation`, `music`; 3 `scene`; 4 `camera`; 5 `building`; 6 `library`, `blender`; 7 `canvas`; 8 `track`, `film`; 9 `studio`, `mcp`, `start` |
| **Neighbors** (`SAME_LAYER`) | The two same-layer imports allowed: `start` imports `studio`, `studio` imports `mcp` |
| **Types from the shell** (`TYPES_FROM_STUDIO`) | `canvas`, `track`, `film` and `mcp` importing anything but types from `studio`; they take `StudioCx` as `cx` |
| **Plain logic** (`PLAIN_LAYERS`) | Layers 1 to 5 importing React, Three, Tauri, `feature-state`, `feature-react`, `lucide-react`, `@/components`, `@/environment` or `@/hooks`, since they run in workers, scripts and tests |
| **The engine** (`midimarble/engine`) | In `simulation`, `new Worker(…)` and any read of a `film` property. `simulation/fixture-projects.ts` is exempt. |
| **Unused code** | Unused variables, parameters and imports |

Tests are exempt from the layer and engine rules. Lint skips `src-tauri/`, `target/`, `dist/`, `.local/` and `blender/`. A new module needs its place in `LAYERS` and in Code layout.

## Running and checking

**Prerequisites:** macOS, Node 24 or later, pnpm 12 (the lab root's `packageManager`) and a Rust toolchain. Blender 5.0 or later for the Film preview, exports and Blender checks: the app finds it in `/Applications`, `~/Applications` or `MIDIMARBLE_BLENDER`, while the `blender:*` and `camera:check` scripts call `/Applications/Blender.app`. The checks run on Blender 5.4. FFmpeg is optional: with it an export joins the frames and the soundtrack (`MIDIMARBLE_FFMPEG`, the `PATH`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`); without it Blender's encoder does.

**Running:** `pnpm install` at the lab root, and once per checkout `zsh scripts/splitter/fetch-onnxruntime.sh` for Split into Parts under `tauri dev` (`tauri build` runs it itself), then in `apps/midimarble`:

- `pnpm start:dev`: the desktop app (`tauri dev`, UI dev server on port 1436); the first build takes minutes
- `pnpm ui:start:dev`: the UI alone in a browser, with a mocked host and no Blender
- `pnpm exec tauri build --debug --bundles app`: a bundled debug build for native checks
- `pnpm exec tauri build --config src-tauri/tauri.prod.conf.json --bundles app`: the release app in `target/release/bundle/macos/`, named MidiMarble with its own app ID (`group.builder.midimarble-v4`), so its settings and recent projects stay apart from the dev builds. The app IDs and the `midimarble-v4:` storage keys keep their -v4 so installs keep their settings, recent projects and splitter model. Layers' foot reads the version from `package.json` and the commit, as "0.0.1 (d11a27aa)"

**Checks,** from `apps/midimarble`, one heavy one at a time:

| Check | What it runs | When |
| --- | --- | --- |
| `pnpm typecheck` | `tsc --noEmit` | Before every commit |
| `pnpm lint` | ESLint with the layer rules | Before every commit |
| `pnpm test` | Vitest unit tests, about a minute, each on a small project of a few notes | Before every commit |
| `pnpm test:e2e` | `*.e2e.test.ts`: the Jingle Bells build, fixtures, Fix, Patterns, camera and performance budgets, one file at a time, several minutes; one file with `pnpm test:e2e <path>` | At milestones and when whole-song logic changes |
| `pnpm test:rust` | `cargo test` in `src-tauri`; the real-Blender round trip is `--lib background_worker_round_trip -- --ignored` | When Rust changes; the round trip when the Blender session or mailbox changes |
| `pnpm test:split` | `tests/split_parts.rs`: the split helper on `tests/fixtures/jingle-bells-split.mp3`, 6.5 s of Jingle Bells (`scripts/splitter/render-test-clip.ts`), its notes against the MIDI's within 50 ms: melody F1 0.91, bass 0.89, drums 0.98, needing 0.85, 0.85 and 0.9. Needs ONNX Runtime fetched and the splitter in the development app's `models/` or `MIDIMARBLE_MODELS`; about 10 s | When the split helper changes |
| `pnpm bindings:check` | Fails if `src/environment/specta/bindings.gen.ts` is stale | When a Tauri command or DTO changes |
| `pnpm words:check` | `scripts/words-check.mjs`: fails on a [words.md](words.md) Not word, in the meaning it is banned for, in UI strings, Rust messages and the MCP guides, under a second; `--every-meaning` lists every Not word for a review | When UI strings, notices, tooltips, tool descriptions or the guides change, and when words.md does |
| `pnpm camera:check` | Bakes the follow camera for `zigzag`, `reference-20` and `jingle-bells` in headless Blender and compares it with `follow-camera.ts`, into `.local/camera/`; `follow-camera.e2e` skips its comparison until these exist | When the follow camera changes, in either language |
| `pnpm blender:check` | About 20 s, in `blender/tests/`: `check_apply_scene.py`, the worker's scene operations; `check_reactions.py`, each reaction's value at frames around a hit and nothing left once it goes; `check_triggers.py`, the Triggers on the exported Jingle Bells and the reactions and Attribute nodes reading them; `check_discard.py`, that a film job ending without a film leaves nothing behind; `check_outliner.py`, that the Outliner reads like Layers, a second sync moves nothing and keeps every driver source, and what a person adds stays put; `check_draft_look.py`, that a Draft frame's wall is within 6 of Final's per channel in every theme and that shadows follow the rules in Film render. Each file's docstring lists its cases | When the worker or a theme changes |
| `pnpm blender:design`, `blender:film`, `blender:preview` | Skins, Decor and marble looks; a film render; preview frames | When skins, the film render or the preview job change |
| `tsx scripts/build-table.ts <out.json> [songs] [gravities] [marbles]` | Builds Jingle Bells, `reference-20` and Ode to Joy at several Gravities with one and two marbles: notes on time, Problems, time, camera | Before merging a builder change: run on both commits and compare |
| `zsh scripts/release-gate.sh <out dir>` | The release gate: every check above but the `blender:design`, `film` and `preview` renders, one at a time under a limit, then the build table against `scripts/build-table-baseline.json` (`compare-build-table.ts` fails a row with fewer notes on time or more Problems). About 25 minutes; `summary.txt` in the out dir | Before every merge to the release branch. A deliberate builder improvement updates the baseline in the same commit, saying why |

`scripts/one-marble-measure.ts` and `pattern-measure.ts` measure placing and Patterns. Films are tested with Draft and stills, and a Final film only at milestones.

## Examples and fixtures

**Examples** are what the start window ships, in `examples/`: `<id>.marble.json` with the song files they point at beside them, loaded on demand by `start/examples.ts` (`import.meta.glob`), which lists them in order with their titles. Opening one copies its song files into the new package. Each is made through the app's own code, never placed by hand: the import sheet's code, then Build Entire Track, a Pattern, Fix or Move Clear through the agents' tools on a real `StudioCx`; a changed example is made again the same way. Its still is `public/examples/<id>.jpg`, a frame of its Draft 560 px wide.

| Example | Content |
| --- | --- |
| `first-notes` | Jingle Bells' first line, 11 notes on one marble from `jingle-bells.mid`, Bass as Backing, built by Build Entire Track, then Fix on each Back on Rail tip; Pegboard |
| `zigzag` | Twelve notes 0.35 s apart, of the marble's own, on one Zigzag; Pegboard |
| `rest` | Five notes, a 1.6 s rest bridged by a Curved Rail, five notes; Pegboard |
| `two-marbles` | Jingle Bells' first 3.6 s, Melody and Bass on two marbles, built; Studio, the example that teaches the look |
| `recording` | `tap-along.wav` and one marble with its 16 suggested notes (the `tap-along` fixture's), built by Build Entire Track at Gravity 0.15, which keeps six pieces in the first frame at its slower pace; Pegboard |
| `christmas` | The whole Jingle Bells, 115 notes on two marbles at Gravity 0.15, in a Christmas look with Decor and Text |

A theme is set the same way, with `applyTheme` through `project.execute`. `examples.test.ts` checks each one's theme and that the small ones open built, with every note on time and no Problems or tips; `examples.e2e.test.ts` checks every example the same way, Christmas included.

**Fixtures** are the tests' projects, in `fixtures/`; the JSON is their source of truth. Each isolates one behavior and states its expected hits. The start window never shows them, so a fixture changes with the test that needs it.

| Fixture | Content |
| --- | --- |
| `staircase` | One marble, eight evenly spaced notes on platforms at nearly one tilt |
| `zigzag` | One marble, sixteen notes on platforms alternating about 26° either way |
| `long-gap` | Hits with a 1.5 s gap bridged by a rail and a tunnel |
| `windmill` | A windmill hit between platforms |
| `two-marbles` | Two marbles with one intended marble collision |
| `jingle-bells` | The refrain from `jingle-bells.mid`, 115 hits on two marbles, from Build Entire Track |
| `reference-20` | The first 20 seconds of the reference short's structure ("Brass Sections") |
| `tap-along` | An original 9.7 s recording (`tap-along.wav`) with 16 suggested hits |

`reference-hits.json` holds the reference short's hit times for Pattern tests.
