# Words

Use these with the person. One word per thing.

| Say | Not | Meaning |
| --- | --- | --- |
| Project | session, file | The document |
| Scene | World, Settings | The whole film, selectable: the first row of Layers |
| Song | source, audio, music | A MIDI file or recording; a project has any number |
| Note | hit (as a noun), MIDI event, contact | One of a marble's notes: "Note 12 of 51", or by pitch, C4. Your keys say `hit` (`hitId`, `hitList`); the person reads Note |
| Beat | onset, transient | An event found in a recording |
| Split into Parts | stems, separate, Stem Splitter | A recording split into Vocals, Drums, Bass, Guitar, Piano and Other, each with its notes (`song.splitParts`) |
| Part | stem, track, layer | What one player of a split recording plays: a lane under the song with the notes it suggests (`get_state.song.songs[].parts`) |
| Give Part a Marble | assign, new marble from part | A part's notes handed to a new marble (`song.giveMarble`) |
| Remove Parts | unsplit, delete parts | Takes a song's parts and their notes away; marbles keep theirs (`song.removeParts`) |
| Marble | ball, lane | The ball |
| Rest | gap, silence | A long pause on a marble's row, "Rest · 2.0 s"; a Curved Rail or a Switchback fills it |
| Dot | ghost, marker | Where a marble is at a note's time |
| Hint | preview, suggestion | What the bar would place, dashed on the wall until it's accepted |
| Sound | instrument, voice, Part (as its name) | The General MIDI program a marble's notes play with: `marble.sound`, and `song.backingSound` for Backing |
| Level | Volume, Gain | How loud a marble or Backing plays, in dB: `marble.level`, `song.backingLevel`; absent is Auto |
| Backing | dropped, unassigned | Notes no marble plays; heard in the film |
| Release | Start, Fall | When a marble is let go, `marble.start.time`; where, its **Position**, is `marble.start.position`. The fixes read Move Release Earlier and Later |
| Starts At | Start, Offset | When the song is first heard in the film: `song.start` (where the file's 0:00 sits) plus its `trimStart`; `moveSong` sets `song.start` |
| Trim Start, Trim End | cut, crop, in and out | The part of its file a song plays, in seconds of the file, as a person drags its clip's ends: `trimSong`, reported as `get_state.song.songs[].trim` |
| Outside the Song | cut off, dropped | The tip on a song whose trim leaves a marble's notes outside it, "3 of Melody's notes are outside the song"; the person's fix is Remove Notes Outside the Song |
| Track Piece | object, prop, asset | One of any kind of thing the marbles run on, when the kind doesn't matter; after the first mention, piece |
| Platform | bar, pad, peg | The piece that plays a note |
| Plays, Moves With | linked, anchored, follows, parented, attached | A platform **Plays** its note (`place.kind: 'plays'`); a piece **Moves With** a moment of a marble's run (`place.kind: 'follows'`); Decor **Moves With** a piece, a marble or the camera (`follows`), under it in Layers. **Follow** is only the camera's Follow Marbles |
| Hop Height | Bounce (for a Pattern) | A Zigzag's or Staircase's `bounce`: how high the marble hops between platforms. **Bounce** is a piece's own, under Physics |
| Rail, Tunnel, Windmill, Bowl | scenery | The other pieces. A Rail's Layout is Drawn, Curve, C, Chain or Switchback |
| On Time, 12 ms Early, 12 ms Late, Missed, Rolls, Blocked, Waiting, Open, Can't Reach | | A note's status. Early and Late carry the milliseconds |
| Track, Film | Compose, Design | The two workspaces |
| Theme | style, preset, look | Dresses the whole film; one per project, chosen in Themes from the title bar |
| Gravity | Marble Speed | How fast all marbles fall; the command stays `marble.speed` |
| Format | Frame, aspect | The shape of the film |
| Tilt | Pitch | The camera's downward angle, `camera.tilt`, in radians |
| Skin | material, asset, prefab | How one piece or marble looks, the film's (`film.skins`): its own, else its Group's, else the theme's |
| Fit | | How a library skin takes a platform's size: **Stretch** or **Keep Proportions** (`fit: 'keep'`) |
| Decor | prop | Things on the wall; no hitbox |
| Reacts To | Section Light | What a Decor item pulses on: its body, a marble or a Marker (`reactsTo`) |
| Text | Screen Title, Wall Title, label | Words in the film, a Decor item **On the Wall** or **On the Screen**; Caption, Song Name and End Card are its Styles |
| Marker | Cue, Section | A named moment such as the Drop, a flag on the ruler; times and reactions can hang on it |
| Pack | bundle, plugin, Installed, added | The file that brings themes, skins and decor, with an AGENTS.md of look notes. Starter, Studio, Neon and Christmas are always there; others are imported once per Mac, for every project |
| Array, Scatter | Decor Pattern, Row | Decor repeated in a Line or Zigzag, or scattered over the free wall; both live until Flatten |
| Image | Post, Grade | The Scene's Exposure and Bloom: the whole frame after the render |
| Layer | object | A row in Layers |
| Shot | keyframe | A camera move at a time |
| Sway | wobble, drift | How much the camera turns and rolls on its own |
| References | moodboard | Images and words for the look |

Write plainly: say what happened and what to do next. Name things in Title Case as the app shows them. Say Note and Rest to the person, as the app does, even where your keys say `hit` and the replies say gap.
