# Words

Use these with the person. One word per thing.

| Say | Not | Meaning |
| --- | --- | --- |
| Project | session, file | The document |
| Scene | World, Settings | The whole film, selectable: the first row of Layers |
| Song | source, audio, music | A MIDI file or recording; a project has any number |
| Note | hit (as a noun), MIDI event, contact | One of a marble's notes: "Note 12 of 51", or by pitch, C4. Your keys say `hit` (`hitId`, `hitList`); the person reads Note |
| Beat | onset, transient | An event found in a recording |
| Split into Parts | stems, separate, Stem Splitter | A recording split into Vocals, Drums, Bass, Guitar, Piano and Other, each with the notes it plays, on the song's right-click menu (`song.splitParts`) |
| Part | stem, track, layer | What one player of a split recording plays: a lane under the song with the notes it suggests, read-only and never Backing; a note is drawn in the color of the one marble that plays it (`get_state.song.songs[].parts`: `notes`, `taken`, `takenBy`) |
| Give Part a Marble | assign, new marble from part | A part's notes handed to a new marble, one at a time; a part's note is one marble's at most, so they move off the marbles that played them, and the part keeps them (`song.giveMarble`, with `from`, `to` and `marbleId` for a stretch or a marble, `marbleId: null` to free them) |
| Remove Parts | unsplit, delete parts | Takes a song's parts and their notes away; marbles keep theirs (`song.removeParts`) |
| Marble | ball, lane | The ball |
| Rest | gap, silence | A long pause on a marble's row, "Rest · 2.0 s"; a Curved Rail or a Switchback fills it |
| Dot | ghost, marker | Where a marble is at a note's time |
| Hint | preview, suggestion | What the bar would place, dashed on the wall until it's accepted |
| Sound | instrument, voice, Part (as its name) | The General MIDI program a marble's notes play with: `marble.sound`, and `song.backingSound` for Backing |
| Level | Volume, Gain | How loud a marble or Backing plays, in dB: `marble.level`, `song.backingLevel`. Absent is automatic: the marble whose notes sit highest as it is, the rest 10 dB under it with nothing under 150 Hz |
| Backing | dropped, unassigned | Notes no marble plays; heard in the film |
| Release | Start, Fall | When a marble is let go, `marble.start.time`; where, its **Position**, is `marble.start.position`. The fixes read Move Release Earlier and Later |
| Starts At | Start, Offset | When the song is first heard in the film: `song.start` (where the file's 0:00 sits) plus its `trimStart`; `moveSong` sets `song.start` |
| Trim Start, Trim End | cut, crop, in and out | The part of its file a song plays, in seconds of the file, as a person drags its clip's ends: `trimSong`, reported as `get_state.song.songs[].trim` |
| Outside the Song | cut off, dropped | The tip on a song whose trim leaves a marble's notes outside it, "3 of Melody's notes are outside the song": kept and silent; the person's fix is Remove Notes Outside the Song |
| Track Piece | object, prop, asset | One of any kind of thing the marbles run on, when the kind doesn't matter; after the first mention, piece |
| Platform | bar, pad, peg | The piece that plays a note |
| Plays, Moves With | linked, anchored, follows | A piece's tie: a platform **Plays** its note (`place.kind: 'plays'`); any piece **Moves With** a moment of a marble's run (`place.kind: 'follows'`). **Follow** is only the camera's Follow Marbles |
| Hop Height | Bounce (for a Pattern) | A Zigzag's or Staircase's `bounce`: how high the marble hops between platforms. **Bounce** is a piece's own, under Physics |
| Rail, Tunnel, Windmill, Bowl | scenery | The other pieces. A Rail's Layout is Drawn, Curve, C, Chain or Switchback |
| On Time, 12 ms Early, 12 ms Late, Missed, Rolls, Blocked, Waiting, Open, Can't Reach | | A note's status. Early and Late carry the milliseconds |
| Track, Film | Compose, Design | The two workspaces |
| Theme | style, preset | Dresses the whole film; one per project |
| Gravity | Marble Speed | How fast all marbles fall; the command stays `marble.speed` |
| Format | Frame, aspect | The shape of the film |
| Tilt | Pitch | The camera's angle; the field stays `pitch` |
| Skin | material, asset | How one piece looks |
| Decor | prop | Things on the wall; no hitbox |
| Pack | bundle, plugin, Installed | A set of themes, skins and decor, added per Mac for every project. One sheet, Packs…, adds, removes and exports them |
| Layer | object | A row in Layers |
| Shot | keyframe | A camera move at a time |
| Sway | wobble, drift | How much the camera turns and rolls on its own |
| References | moodboard | Images and words for the look |

Write plainly: say what happened and what to do next. Name things in Title Case as the app shows them. Say Note and Rest to the person, as the app does, even where your keys say `hit` and the replies say gap.
