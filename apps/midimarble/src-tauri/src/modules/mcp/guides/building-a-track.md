# Building a track

Each marble falls and bounces. A **note** is a moment in the song a marble must strike; your keys name it a hit (`hitId`, `hitList`), the person reads Note. A **platform** tied to a note plays it. A long pause between two notes is a **rest**; replies call it a long gap (`gapPiece`). Units are meters and seconds, y points up, angles are radians (positive tilts to the left).

## Songs

A project has any number of songs, and a marble needs none.

- **MIDI**: `run_command('file.importMidi', { path, parts? })`. Without `parts` one marble plays the melody, the melodic instrument whose notes sit highest, and every other note is Backing. `parts`, such as `['Melody', 'Bass']`, gives each named part a marble of its own. The reply's `parts` lists each part with what it became: `marble`, `backing` or, for drums, `left out`.
- **Where it lands**: a song's first note, or a recording's first beat, lands at 0.5 s, never before 0, and each marble is released 0.5 s before its own first note. Beside other songs the first note lands at the playhead when it is past 0. A hit's time is the MIDI note's time plus the song's `start` (`get_state.song.songs`).
- **Line up a recording of the same song**: compare first notes in `get_state.song.songs`, `moveSong` the recording, then `play.range` and ask the person.
- **Recording** (a video's sound counts): comes in as the song alone. `run_command('song.splitParts', { songId })` splits it into Vocals, Drums, Bass, Guitar, Piano and Other, each with its notes, about 15 s a minute of song; the first split on a Mac also downloads the splitter, 60 MB. It answers when done.
- **Part notes** are read-only suggestions that stay on the part, never Backing, each played by one marble at most. `run_command('song.giveMarble', { songId, part: 'Bass' })` hands them to a new marble named after the part, at least 180 ms apart, tied to the recording.
- `from` and `to` (seconds) hand over a stretch; `marbleId` (an id or a name) hands them to that marble, moving a note from another marble with its platform and leaving one too close to its notes; `marbleId: null` frees them. To have a marble play a part instead of its own notes from a time on, first `{ type: 'removeHits', marbleId, from }`. Given again, the new marble takes them over.
- `song.removeParts { songId }` takes the parts away; marbles keep their notes. `get_state.song.songs[].parts` has each part's `notes`, `taken` and `takenBy` per marble.
- A sung melody comes out about 70 to 80 % right, an instrument about 90 to 95 %: check the notes on the marble's row before building.
- `songId` may be left out for the selected or only song.

## Build the whole track

`run_command('build.track')`, Build Entire Track, builds every marble's open hits in time order. It starts each bare marble on a short Rail, ends each in a Bowl, bridges rests, and where a stretch of notes starts places a Zigzag over up to 8 notes, else a Staircase, when one fits. Pieces already there stay; it turns one only when nothing else works and says so. One Undo step.

- **Waiting**: it answers when done, usually in a minute or two, and after 4 minutes at the latest with `running: true` while the build goes on. `args: { wait: false }` answers at once.
- **Progress**: `run_command('build.status')` answers at once, even while `build.track` waits: `running`, `done` of `total` notes on time, `at` (the note's time it works on); once it ends, `running: false` with `lastBuild` and the hit summary. Poll it every 15 to 30 s rather than `get_state`. `build.stop` stops and keeps what it built.
- **Refusal** (`lastBuild.refusal`): the frame can't hold every release, and nothing is placed. Move a release nearer the others with `updateMarble`'s `start.position`, by the distance named, and build again.
- **Attention** (`lastBuild.attention`): a hit it couldn't solve; it builds the rest.
- **Stall** (`lastBuild.stall`): no new note for 30 s; it stops, keeps what it built and names the note and why. Go on with Rebuild From Here or `build.fix`.
- **Rebuild From Here**: `args: { from: hitId }` keeps everything before that hit, on every marble, and builds the rest again as one Undo step: turn a platform by hand, rebuild from its hit, and the track follows your edit. `run_command('build.rebuildFrom', { select: [key] })` does the same from a hit's or piece's key or the person's selection, and waits the same way.
- **Rest pieces**: `args: { gapPiece: 'rail' }`, `'switchback'` or `'chain'` tries that Rail layout first across every rest (see Rests).
- **A marble's `build`** steers its Patterns, rarely needed: `{ type: 'updateMarble', marbleId, patch: { build: { tolerance: 0.05, lookAhead: 4, variety: 3 } } }`. `tolerance` is meters (10 cm by default, how close a Pattern keeps the marble to its line), `lookAhead` notes built on trial past a Pattern (0 to 8, default 2), `variety` 0 for a Zigzag before a Staircase everywhere or another number as a seed that picks per stretch.

The same project and calls always give the same track. Build marbles together in time order, since they can hit each other's pieces.

## Patterns

A Pattern makes a stretch of the track one shape, a live Group, on a song with or without pieces. `get_state.patterns` lists the kinds and what each takes: `zigzag` and `staircase` play notes, `longRail` (Curved Rail) and `switchback` fill rests.

```
{ type: 'applyPattern', marbleId, from, to, kind: 'zigzag', width, bounce, maxTilt, dryRun: true }
```

- `from` and `to` are seconds. `width` is meters; `bounce` is the person's **Hop Height**, 0.3 to 0.7, higher for less fall per hit; `maxTilt` is degrees, 40 unless asked.
- Leave `width` out and the app picks one that fits: a Zigzag starts from the widest its fastest hop allows, 8 cm on 0.21 s hops at Gravity 0.3, 10 cm on 0.235 s hops and slower. A `width` you give is kept or refused, never changed.
- **`applyPattern` takes its own `project.execute` call**, nothing else in it: send other commands first. Its reply's `group` has the `id` and `pieceIds` it placed; `{ type: 'applySkin', assetId, ids: [group.id] }` dresses the whole Pattern in the next call, and a refit keeps it.

### Ask first with `dryRun`

`dryRun: true` answers exactly what applying would and changes nothing. A Pattern lands only when every hit fits and no hit that was on time goes off, with no new Problems; it never falls back silently.

- `fits`; `verdicts`, one `{ hitId, fits, words }` per hit; `refusal`, the hit and why; `ending`, the later hit it would break.
- `offers` comes with every refusal: what fits instead, a `width` 2 cm either side of yours or a shorter `from` and `to`, each with `label` and `words`. Empty means none fits: try another range, width or kind, or build the notes before it first.
- `measures`: `onTime`, `columnStraightness`, `dropPerHit`, `largestDrop`, `medianTilt`. The reference short's columns are 9 to 11 cm apart and fall 3.6 to 5.4 cm per note, platforms at about 10°.

### How a Pattern fits

- On a built song it follows the way the track goes, so what comes after can stay; `movedAfter` counts pieces that had to move.
- Inside a Pattern a pause of 0.55 s or more, or a hop too long for a bounce, gets a Curved Rail. To bridge a section change, ask one Zigzag across it rather than a `longRail` then a Zigzag, which can leave the marble where the Zigzag can't start. A rail already holding a rest joins the Group.
- A marble with nothing before the range starts just above it; a Pattern on the notes before it later moves the release back and fits what follows again. With pieces before the range and open notes between, the first hit is out of order and the refusal names which hits to build first.
- Changing an earlier Pattern fits later ones again.
- `{ type: 'flattenPattern', groupId }` keeps its pieces as they are, to edit one by one, and removes the Pattern.

## One step at a time

`run_command('build.propose', { marbleId, hitIds: [hitId], kind? })` says what would be placed and changes nothing. `run_command('build.accept', { proposalId })` lands exactly that as one Undo step, and refuses a proposal made before the track last changed: propose again. Its reply's `selection` is what landed, ready for an `updatePiece`.

**Without `kind`** it is Next, Build Entire Track's step at the next open hit (`get_state.marbles[].nextOpen`), with the marble's `build`: you, the person and `build.track` get the same pieces. `chose` says what: `platform`, `zigzag` or `staircase`, or for the rest before the hit `longRail`, `rail`, `switchback` or `chain`. It never changes a piece before the hit; where only that would reach it the reply is `refused`, and `build.fix` on the piece before or `build.rebuildFrom` an earlier hit is your call.

**With `kind`**, placed as asked:

- `platform` or `windmill` for the note itself; `flip` for a note's platform; `remove` for its piece; `fix` for what Fix would change on the first of their pieces with a Problem.
- `rail`, `chain` or `tunnel`: a plain piece across the rest before the note. A `platform` after a rest is placed where the marble falls through it.
- `zigzag` or `staircase` over the notes in `hitIds` (with `width`, `bounce`, `maxTilt` if wanted); `longRail` or `switchback` for the rest before the note.
- `movePattern` with `groupId` moves a live Pattern whole: `dot` puts its first note's dot there, `shift` moves it that many notes along; notes it leaves keep their pieces.

**The reply**:

- `status`: `fits`; `problems` (it would land with the `reasons` listed; accepting is your call); `refused` (`words` says why); `buildUpTo` (earlier notes have no piece; `words` names the first).
- `notes`: `{ hitId, number, time, state, words }` per note, `state` being `onTime`, `reached` (a piece can still play it) or `off`. `changes`: the pieces it would change, remove or move.
- `facts`: `onTime`, `total`, `lost`, `strikes`, `rolls`, `passThroughs`, `touching`, `crossings`, `isNearPace`, `hasRoomAtNext`, each counting only what is new.
- A Pattern's `measures`: `columnSpacing`, `dropPerHit` and `largestDrop` in meters, `medianTilt` and `steepestTilt` in degrees, `columnStraightness`, `onTime`, `extraStrikes`, `rolls`, `touching`; compare with the reference (Patterns, Ask first).

Other steps: `build.fix` with a platform in `args.select` solves its tilt and bounce; with nothing selected it fixes the whole run. `edit.firstProblem` shows the person the first problem. `build.addBowl` ends a marble in a catch once all its hits are on time.

## Reading hits

`get_state.marbles[].hitList` lists every hit as `hitColumns` says: id, time, note, status, its dot (where the marble is then) and the song it is tied to. `hasDot` means a platform can go there now. Each piece in `layers.pieces` has its `angle` and `params`.

| Status | Meaning | Fix |
| --- | --- | --- |
| Early / Late, by ms | off by 5 to 20 ms | tilt or move the platform |
| Missed | the marble passes the platform | `build.fix` |
| Rolls | it rests or rolls on it | tilt it |
| Blocked | the marble's own run already passes through the platform's spot earlier | `build.fix` |
| Can't Reach | no platform can play it: too soon after the release, or after the marble fell or lay still | change the hits before, move the release (`updateMarble` `start.time` or `start.position`), or make it Backing with `edit.makeBacking` |

`build.fix` fixes broken hits; for an Open hit, change the hits before it or place it by hit.

Problems about the frame (a marble out of frame) are the camera's, not the hits': see film-look, The camera.

## How a track should look

Next, Build Entire Track, `build.propose` and `build.fix` share these rules. Timing comes first; a person's hand edit is never undone to meet them.

- **Pieces don't touch**: at least 1.2 cm apart on the wall, skins included, else "Platform 12 touches Platform 13".
- **A marble strikes a platform once**: "Melody strikes Platform 12 twice" is a problem. Rides on a rail or in a Bowl and what follows a marble's last note don't count. "Melody bounces back onto Rail 4" means the next note's platform sends it back: change that platform.
- **Marbles may cross** another's path as long as they touch neither that marble nor its pieces. A marble stays in its band where it can, and always in frame.

To fix a touching pair or a second strike, try in this order, reading `hits` after each and Undoing a try that breaks one, since every bounce follows the one before:

1. **Shorten** (touching only): `updatePiece` with a smaller `params.length`, down to about two thirds, while the marble still strikes it.
2. **Move** (touching only): `updatePiece` with `place: { contactAt }`, 0.15 to 0.85, sliding it along its surface under the same strike.
3. **Tilt**: a new `angle` on it or the platform before. `build.fix` tries 1 to 3 itself.
4. **Rebuild From Here** from the hit before them.

### A line to follow

Each marble's band runs straight down from its release. To send it another way: `{ type: 'updateMarble', marbleId, patch: { guide: { points: [{ x, y }, ...] } } }`, highest to lowest. Building then keeps the marble near the line and refuses a dot outside its band; nothing already placed moves. Keep it straight down to the first note. Up to about 2 m sideways per meter of drop every note still plays; at 3 m notes are lost.

## Rests

Two notes further apart than one bounce holds are a rest: about 0.7 s at the default Gravity, 0.6 to 2 s by rhythm and Gravity. A free-falling marble drops about 5 m in 2 s and leaves the track. Building tries a single Curved Rail (through a rest of up to 1.55 s), then a straight Rail where one reads well, then a Rail with the Switchback layout. `'chain'` is curved turns and falls back to the Switchback layout when its turns would hold the marble. A rail, tunnel or windmill never plays a note, and a marble riding one can't strike until it leaves.

- **To place your own**: `{ type: 'placePiece', pieceType: 'rail', hit: { marbleId, hitId }, params: { entryDelay: 0.3 } }` on the hit before the rest, `entryDelay` being seconds after that hit the marble meets it. `path` sets its shape, or `layout: 'switchback'`, `'chain'`, `'c'` or `'curve'` with `params` such as `turns`, `width` and `drop`. Building keeps a rail or tunnel that bridges a rest. A Curved Rail or Switchback that building places across a rest is a live Pattern: `flattenPattern` before editing its pieces.
- **Too many rails**: a song of held notes, such as Jingle Bells' half notes, gets a rail every third note (8 rails in its first 32 notes) and reads choppy. Lower Gravity before building, `run_command('marble.speed', { value: 0.15 })` on a track with no pieces, which turns notes just over the line back into bounces (6 rails and an 8-note Zigzag there); or fit one Zigzag over the phrase with `applyPattern`, which holds long notes on Curved Rails inside it. A note a full second long stays a rest at any Gravity.

## Gravity

`get_state.gravity`, 0.05 to 2, 0.25 by default, a share of Earth's. Change it with `run_command('marble.speed', { value })`: live Patterns fit again in the same Undo step, and a change that stops a note playing or adds a Problem is refused with the reason. Lower gives smaller hops and denser columns. A Zigzag's tilt comes from Width against the drop per hop: only more Gravity or longer notes flatten it. At Gravity 0.25 and 0.4 s notes a 10 cm Zigzag tilts about 26° at 7 cm per note; at 0.5 about 12° at 15 cm. Build again after changing it.

## A shorter film

- `{ type: 'trimSong', songId, start, end }` sets the part of the file a song plays, in seconds of the file (a timeline time less the song's `start`), `null` for the file's own start or end; at least 0.5 s long. Widening the trim, or `null`, brings back what it hid.
- **A start trim moves the song** earlier by what it cuts, with its Backing, its tied hits and a marble that plays only it, on a 25 ms grid, so the film still opens on the music. Decor and shots timed in seconds stay at their times; ones timed to a note or a Marker move with the song (film-look, Timing). An end trim moves nothing.
- `get_state.song.songs[]` then has `trim`, `plays` (where it plays on the timeline) and `notesOutside`. A marble's hits outside the trim stay on it, silent; remove them with `removeHits`, which takes their platforms, ideally before building.
- **End on a phrase**: `get_state.song.songs[].phrases` lists a MIDI song's 4-bar phrases (`barSeconds`) as `{ from, to, notes }` in timeline seconds. For a film of about N seconds take the phrase `to` nearest before N, then in one `project.execute`: `{ type: 'trimSong', songId, start: null, end }` with `end` that `to` less the song's `start`; `{ type: 'removeHits', marbleId, from }` with that `to`; `{ type: 'updateProject', patch: { length } }` about 1.5 s past it so the last note rings. Or `film.fitToSong` fits the length to the trimmed song. A recording has no phrases: trim at a rest.
- `{ type: 'moveSong', songId, start }` is the one way to change a song's start: its Backing, its tied hits and a marble that plays only it move along, released before 0 if need be; other hits stay, and only a note before 0 stops a move. A recording can start before 0, which cuts what falls there.

## Sound and Level

- A marble plays with its `sound`, a General MIDI program 0 to 127; Backing with its song's `backingSound`.
- **Level** in dB: `{ type: 'updateMarble', marbleId, patch: { level: -6 } }`, `{ type: 'updateSong', songId, patch: { backingLevel: -10 } }`. Left out or `null` is automatic: the highest marble as it is, the rest 10 dB under with nothing under 150 Hz. `-120` is silent; there is no mute in the project (Mute and Solo are the person's, for listening).
- **A recording plays itself**: a hit tied to an `audio` song, a recording's Backing, a part's note and a hit without `pitch` make no sound. To hear a recording instead of a MIDI file's instruments, import it beside the MIDI song and set each marble's `level` and the MIDI song's `backingLevel` to `-120`.
- The film's sound is exported at −14 LUFS.

## project.execute

`run_command('project.execute', { label: 'Place Platform', commands: [...] })` applies all commands as one Undo step. An invalid batch changes nothing and names the field that went wrong; a batch that changes nothing answers `changed: false`.

**Rules for every command**

- `add…` replaces what has the same id. `update…` changes the fields in `patch`; `null` deletes a field.
- A piece's `params` and `place`, a marble's `start` and `build` and a song's `tempo` take only what changes: `params: { length: 0.08 }` leaves the rest, `start: { velocity: null }` to a plain drop, `place: { contactAt: 0.4 }` slides a platform. A `place` of another `kind` replaces the whole place.
- An unknown field, or a marble, hit, piece, song, file or type that isn't there, is refused.
- Ids you make are 1 to 64 letters, digits, `-` or `_`, **no dots**.

**Pieces**

- `{ type: 'placePiece', pieceType: 'platform', hit: { marbleId, hitId }, angle?, params? }`: tied to a hit, like clicking its dot; without `angle` the app picks.
- `{ type: 'placePiece', pieceType: 'rail', position: { x, y }, path: [{ x, y }, ...] }`: tied to nothing; `paths` adds more paths to the Rail. Types: `platform`, `rail`, `tunnel`, `windmill`, `bowl`.
- `{ type: 'addPiece', piece }`, `{ type: 'updatePiece', pieceId, patch: { angle: 0.2 } }`, `{ type: 'removePieces', pieceIds }`. A piece is `{ id, name?, labelColor?, type, layout?, params, angle, place, path? }`, its skin the film's (film-look, Skins); `place` is `{ kind: 'free', position: { x, y } }`, `{ kind: 'plays', marbleId, hitId, contactAt }` (a platform) or `{ kind: 'follows', marbleId, hitId, contactAt?, offset? }`.
- Platform params: `length`, `thickness`, `depth`, `bounce`.
- `{ type: 'applySkin', assetId, pieceType }`, `{ type: 'applySkin', assetId, ids }` and `{ type: 'setSkin', target, skin }`: see film-look, Skins.
- `{ type: 'addGroup', group: { id, name, marbleId?, pieceIds } }`, `{ type: 'updateGroup', groupId, patch }`, `{ type: 'removeGroups', groupIds }`.

**Marbles**

- `{ type: 'addMarble', marble }`, a marble being `{ id, name, labelColor, sound, radius, start: { position: { x, y }, time }, hits }`. **Its release stays at the `start.time` you give, such as 0, even with hits in the same call**: set it about 0.5 s before the first hit, or let `song.giveMarble` make the marble.
- `{ type: 'updateMarble', marbleId, patch }`. `start.time` is the **Release**, `start.position` its **Position**. `radius` is meters, 0.012 as usual; changing it moves hits, so read `hits`.
- `{ type: 'removeMarble', marbleId }` takes its tied pieces and hits; a MIDI song's hits go back to its Backing with their ids.

**Hits**

- `{ type: 'upsertHits', marbleId, hits: [{ id, time, pitch?, velocity?, duration?, songId? }] }`. A hit's `songId` ties it to a song so it moves with it; without one it is the marble's own.
- `{ type: 'removeHits', marbleId, hitIds }`, or `{ type: 'removeHits', marbleId, from, to }` for every note from `from` (included) to before `to`, either end left out meaning the first or last note: `{ from: 20 }` keeps the first 20 s. Their platforms go too; the reply says how many.
- `{ type: 'assignHits', hitIds, marbleId }` hands hits and their platforms to another marble; `marbleId: 'backing'` makes them Backing and removes their platforms. A piece that followed a hit moves to the nearest hit left.

**Songs and project**

- `{ type: 'addSong', song: { id, name, kind, path, start, backing: [] } }`, `{ type: 'updateSong', songId, patch: { tempo: { bpm, beatsPerBar }, backingSound } }`, `{ type: 'moveSong', songId, start }`, `{ type: 'trimSong', songId, start, end }`, `{ type: 'removeSong', songId }`. Removing a song takes its Backing; hits a marble plays stay and lose their `songId`.
- Markers are named moments, such as the Drop: `{ type: 'addMarker', marker: { id, name, time, songId? } }`, `{ type: 'updateMarker', markerId, patch: { name, time, songId } }`, `{ type: 'removeMarker', markerId }`, listed in time order in `get_state.markers`. With a `songId` a Marker moves with the song as its tied notes do; a removed song leaves it untied. Each Marker keys Triggers in Blender from it to the next Marker (film-look, Triggers).
- `{ type: 'updateProject', patch: { title, length, format: { width, height }, gravity } }`: `length` in seconds, up to an hour, or the song's length when longer (`get_state.project.length`). Set Gravity with `marble.speed` instead.
- `{ type: 'updateFilm', film: { ... } }`: see film-look.
