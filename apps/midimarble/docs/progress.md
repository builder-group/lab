# Progress

Where the build stands today. Update this page in place; it stays about a page, and git keeps the history. How to run the app and each check is in [architecture.md](architecture.md), Running and checking; how a person makes a short, in [ux.md](ux.md), Making a short.

## Current state

Round 3, the film foundation, is built and waiting for the owner's test in the native window.

- **Track:** marbles, songs, notes and Backing; Platform, Rail with its Layouts, Tunnel, Windmill and Bowl. Next, Build Entire Track, Rebuild From Here and one Fix. A run is hops from stored hand-overs, so edits stay local. Problems are physics only.
- **Patterns:** Zigzag and Staircase over notes, Curved Rail and Switchback on a rest, checked before they're applied; Groups and Flatten. Build Entire Track places them where they fit and keep the marble near its line.
- **The bar** builds note by note on `propose` and `acceptProposal`: Next is Build Entire Track's step at the note with what's behind held (`nextBuildStep`); agents use `build.propose` without a kind and `build.accept`. Guide lines show on the wall (an agent sets them; no editing UI yet), with the runs and hitboxes as Overlays.
- **Data:** `marble-project@7`, no migrations, since the app hasn't shipped. Track defines bodies; Film gives them their look. A marble has one color. What pieces, marbles and Groups wear is `film.skins`, a body's own over its Group's over the theme's, with Fit.
- **Film:** a Theme (the whole look) with skins, Lights, Wall and the Scene's Image (Exposure, Bloom); Camera with Shots; Decor that can Move With a piece, a marble or the camera, in Arrays (Line, Zigzag) and Scatters; the Theme picker from the Scene's Theme row, each theme shown on this film by a Blender still. Film's Problems are clear output mistakes only.
- **Packs:** Starter, Studio, Neon and Christmas are always there, each with an `AGENTS.md` agents get; others are imported once per Mac, read-only. Packs, from the title bar, shows what each holds and manages them; New Pack… there makes a Pack of your own from the open film, which ＋ and Remove from Pack keep filling and Show in Finder shares. The Theme and skin pickers and Insert share one grid of tiles, each tile's box naming its Pack. Make a Copy turns a Pack skin into the project's own under This Project. Make a Copy turns a Pack skin into the project's own under This Project.
- **Text and timing:** one Text, a Decor item, On the Wall or On the Screen (Caption, Song Name, End Card, Plate). The screen is its own Blender scene laid over each finished frame, so stills, Draft and Final show it sharp and in exactly its color; FFmpeg only joins frames and sound. Decor's In and Out and a Shot's Time are seconds, or a note or a Marker with an offset that moves with the song.
- **Markers and Triggers:** Markers on the ruler (M, drag, double-click to rename) move with their song. Every sync writes Triggers into Blender: `Hit · since` and the rest on holders and skins, each Marker's and Every Bar's on the Scene, and Struck Notes.
- **Reactions:** On Hit has Light Up (stays lit to the film's end or the next Marker), Flash, Press, Wobble and a marble's Squash. Decor reacts through Reacts To (a Pulse); Burst and Color Wash are Starter Decor. All of it is simple-expression drivers, Attribute nodes and closed-form Geometry Nodes, so a film render runs no Python. Together on Jingle Bells they cost about 9 ms a 720p Draft frame over 0.2 s.
- **Blender:** the Outliner reads like Layers, in a MidiMarble collection. Open in Blender opens one Decor item or a project's own skin as its file. An agent's `agent/scene.py` runs after every sync into Made by Agent, with errors reported back.
- **Export:** Draft and Final at −14 LUFS, true peak −1 dB, the melody 10 dB over the rest by default. A Draft of the test week's 25 s films takes about 3.5 to 4 minutes at 720p. A Final takes about 1.9 s a frame, 22 to 24 minutes, once mist, fog and halo assets have Shadow off. A stretch or the Repeat Range exports alone. The estimate scales the last film of that quality on this Mac by the scene's background render.
- **Agents:** MCP only, connected from the Agent menu; no chat in the window. A small film over MCP takes 7 calls and about 2 min, Draft included. `get_state({ only })` and paged hits keep a long song's state small; `build.status` and `export.status` follow long jobs; `preview_frame` takes about a second in a scene of 4,600 objects and `preview_clip` shows a stretch as a contact sheet.
- **Split into Parts:** a recording's action, like Logic's Stem Splitter, in a helper process on ONNX Runtime with progress and Stop. Each part is a lane with its waveform and read-only notes, Mute and Solo; its notes hand over as MIDI notes do, one marble each, or all at once with Give Part a Marble; Remove Parts takes them away. Parts are kept in the package as AAC. The splitter downloads on first use, from an address that isn't set yet.
- **Trimming a song:** dragging a clip's ends trims it non-destructively; a start trim moves the song and everything tied to it earlier, so the film still opens on the music. A marble's notes outside stay, silent, with the Outside the Song tip.
- **Timeline and length:** 0 is the film's first frame. An import lands the first note at 0.5 s and releases each marble 0.5 s before its own first note. The length changes only when typed, dragged, fitted by Fit to Song, or set by the first song into a project without notes; a Bowl's catch and taps past the end stretch it and say so.
- **Defaults:** platforms 3 cm by 13 cm, 30 mm lens, Turn 95°, Tilt 0.56, Distance 55 cm, Sway 0, Gravity 0.25, Pegboard for a new project; the Two Marbles and Christmas examples wear Studio. Why: references.md.

## Verified

Each line names the commit it ran on; later commits may have changed what it checked.

- Round 3's reactions at `1cdf6fd2`: `check_reactions.py` holds Light Up, Flash, Squash, Pulse, Burst and Color Wash to their values around a hit in headless Blender, and Draft stills and clips show them in Studio, Pegboard and Neon.
- Trimming a song at `d1a37dbf`, 10 Nov 2026, in the browser build in headless Chrome: a start trim moved First Notes 1.6 s earlier with all 11 notes on time, the Outside the Song tip and its fix, an end trim with Fit to Song, and a split Jingle Bells render trimmed with its lanes following. Unit tests 1428, every e2e file, `test:split`, `bindings:check`, `blender:check`, and the build table 0 rows worse, 268 s against 257 s.
- Split into Parts at `ab72b625` and `e4d4a6be`, 9 Nov 2026. The release helper on 4 threads splits the 34 s Jingle Bells render in 8.4 s, 2.6 GB at the peak; notes within 50 ms of the MIDI: melody F1 0.95, drums 0.996, bass 0.83. Two MUSDB18 samples: vocals 9.3 dB SDR, sung notes F1 0.74 and 0.77. `pnpm test:split`: melody 0.91, bass 0.89, drums 0.98. Part notes selected and handed over in the browser build with a replayed split.
- Next as Build Entire Track's step at `800f40b4`, 9 Nov 2026, in Node on one thread, stepping Jingle Bells from nothing: one marble, a median of 0.28 s a step, the slowest 3.1 s; two marbles, a median of 0.26 s, the slowest 5.4 s. Every step but one fit; one two-marble note at 0:12 needs an earlier piece changed.
- Every check in Running and checking, one at a time, at `f7e7d133`, 8 Nov 2026, Blender 5.4.0 Alpha: unit tests, each e2e file alone (imported Jingle Bells 115 of 115 on time, a Bowl for each marble, nothing touching), `test:rust` with the Blender round trip, `camera:check` to 0 mm and 0.016°, `blender:check`.
- `scripts/build-table.ts`, all 16 rows at `3293cae0`, 8 Nov 2026: every row plays every note with 0 Problems and builds the same track as the baseline. Two-marble Jingle Bells builds in one attempt at every Gravity.
- Editing speed at `63e3ce6c` on two-marble Jingle Bells, against every budget in [ux-review.md](ux-review.md).
- Fix on Jingle Bells at `b1d40421`: 4 Melody notes handed to Backing recover fully in about 5 s; with 6, Fix cuts 44 broken notes to 33 in about 17 s and says what's left.
- Patterns on the reference's note times at `d8d9316f`: 58 of 58 on time at Gravity 0.5, nothing struck twice. On 638 ranges of the fixtures at `f26c7f7a`, none left a track worse (references.md).

## Not verified

Nobody has looked at round 3 in the native window. Unless a line says otherwise, these were checked by unit tests, headless Blender or the browser build only.

- **Bodies and skins:** the Group's Skin row, Fit, Moves With, the Decor panel's +, the Layers nesting and Select Same Skin. Dragging Decor onto a body in Layers isn't built.
- **Reactions:** the On Hit sub-panel, Reacts To, and the Burst and Color Wash panels, their hover states and look. The app's look draws none of them; they show only in Blender's frames.
- **Image:** on Neon, Bloom at 0 changes the picture little; whether Bloom should matter more there isn't judged.
- **Text and timing:** the Text inspector's Place, the anchor menu on In, Out and a Shot's Time, the Text row's drags, the notice for a removed Marker, and a whole Final film with Text on the screen.
- **Themes:** the sheet's Blender stills from the worker, and the film's scene put back after them. Import Pack…, New Pack…, its ＋ and Remove from Pack, and Remove are covered by `cargo test` and unit tests, not run through the app.
- **Blender round trip:** Open in Blender on a skin's file in a second Blender window, the sync on coming back, the alert and the inspector header's ⋯. A script that edits app data in place (a shared mesh, a material's nodes) isn't caught.
- **Triggers** in a Final film and with motion blur, and an Attribute node reading an animated Trigger in Cycles.
- **Older:** the bar, Fix and `build.propose` in the window; Split into Parts there (the helper from the menu, a real download address, an MP4's sound, WebKit playing a soloed part in step); export through the sheet, the unsaved-example save panel and a covered window; a whole Final film at the default camera.
- **The opening push-in in motion:** Jingle Bells eases from about 0.79 m to 0.65 m by 7 s, judged from numbers and stills. If it reads too fast, lengthen `OPENING_ZOOM_EASE`.

## Known problems

- **Reactions on a made skin:** Light Up and Squash work only on Pack skins; a skin made in Blender reacts through its `MM_REACT_` parts with Press, Wobble and Flash.
- **Split into Parts:** a sung melody comes out about 70 to 80 % right, an instrument 90 to 95 %, a bass about 85 % with extra notes where a held note sounds again. The splitter's licence and download address block a release (architecture.md). A debug build splits several times slower than a release one. Intel Macs can't split. Remove Parts leaves the parts' files in the package, about 20 MB for a 3-minute song.
- **Long songs don't finish:** Build Entire Track on the 204 s two-marble song (690 notes, `.local/perf/long.marble.json`) stops by the stall rule at 1:17 after 375 s, with 256 notes on time and 4 Problems. At its 2 s rests no Rail or Switchback keeps the pace limit without crossing a marble's earlier path. A search costs 0.45 to 0.9 s, about 1.4 s past a marble that fell out.
- **Slow answers:** Patterns make Build Entire Track take 3 to 14 s on `reference-20` and Ode to Joy, about 1.4 s a Pattern check. A Pattern that doesn't fit takes 5 to 20 s to refuse on built Jingle Bells; the dropdown's Pattern rows can take 16 s. A rest's hint takes about 1 s in Node, where 300 ms is the budget; not measured in the app. A 7-Group run takes 24 s with nothing moving on the wall.
- **Patterns at Gravity 0.25** refuse more on a built track and on fast uneven rhythm: Staircases fit 11 of 42 on built two-marble Jingle Bells, a Curved Rail about half the time. Dense and flat Zigzags don't come together (references.md, Measured limits). A recreation of the reference scores about 7.5 of 10, with fewer pieces per frame.
- **Back on Rail** reads the marble's path and shows as a tip outside the Problems count; the build table leaves 1, a Switchback at Gravity 0.3.
- **Build Entire Track** lands without the edit rule's chain (`landWorkedOut`). Jingle Bells' melody alone at Gravity 0.3 gets 41 of 51 where plain placement gets 51. After a Pattern in the middle of a bare song it names the notes before it instead of moving the release back. Jingle Bells passing on its first release position at Gravity 0.25 is one song's luck.
- **Fix** on two-marble songs at Gravity 0.25 recovers 2 of 7 fully over 2 to 8 broken notes; one-marble songs recover every time. The bar's Next lands what `propose` offers even with a fault, saying so: 2 of 26 on Jingle Bells' Melody.
- **Camera:** with two marbles at Gravity 0.3 to 0.5 it frames a little wider (0.70 to 0.72 m against 0.62 to 0.66); at 3 s and 30 s of Jingle Bells the bass touches the frame's edge for a frame or two.
- **Fixtures:** `long-gap` has a marble passing through a skin. Fixtures keep 15 cm deep bars, and all but Jingle Bells and `staircase` 9 cm long ones. The 204 s performance song doesn't open under `marble-project@7` and needs building again.
- **Wall and drags:** applying a Pattern can zoom the wall out a little (17 % to 11 % on Jingle Bells). A drag's chip can run past a narrow wall's edge at 1280 px. A platform dragged off its dot lands 60 to 220 ms after release and can differ from the preview. Dragging a platform on a fresh Pattern's flattened pieces names its Undo step Change Marble.
- **Look:** the app's look shows no theme, so a theme shows only once Blender's frames are rendered. Switching Track and Film rebuilds Film's look or the wall each time, 50 to 80 ms. No Problem for a missing asset: only Blender knows, and only while open. Cat's-Eye reads weakly on a platform of its hue.

## Next steps

Playground projects and Jingle Bells are the test ground throughout.

1. The owner tests round 3 in the native window, starting from Not verified; fix what the test finds.
2. A Final film of Jingle Bells
3. Films: Jingle Bells V4
4. **Last step and final validation:** recreate the reference short through the app. If the app can't do it, iterate on the app, not the one film.

## Decided, not built

- **Keys:** a gentle run with one key per note that lights as the marble rolls onto it. After the films unless the reference needs them.
- **Fixed assemblies** (a funnel, a showpiece) as a Track Piece from a Pack, Blender or an agent, later Save as Piece from a Group. Its speed-matching needs a test.
- **More Patterns:** C and Chain.
- **Garland** for Jingle Bells, as a Blender object

Parked: Start and End handles, rail-based looping, lights on the canvas and a light's timeline row.

## Ideas

Every idea from the owner, research and reviews, with where it stands.

- **Tiers of closeness**, a tolerance-tiers overlay and **Try another**: wait for a ranking variant that passes the gate. Tiers came closest of three tried and cost the most time. `propose` gives one answer per kind today, so a second option means a new search.
- **The guide line in the UI** (points like a Rail, a band whose width is the tolerance), **points on the line** for agents, and **Patterns along the line**: wait for the ranking result and a measured Pattern-first test. Jingle Bells' melody got 0 % by Pattern.
- **A Chain for long rests:** waits for C and Chain as Patterns.
- **The marble small in view** as a tip: waits for its threshold from the reference films.
- **Export loudness** as a setting: waits for the next export round.
- **Hold to run through notes, building while the song plays:** waits for the first milestone; needs `propose` answering while audio plays.
- **Picking 30 s of a long song:** waits for the import sheet's next round.
- **Melody and bass swap, a second marble sharing the wall, bass columns:** wait for the second-marble step.
- **A Rust engine:** waits for a test showing the simulation makes a press slow.
- **Measures of how a track looks:** only if the agent test shows a need.
- **The recordings path**, **film sections and scene presets**, **viral features** (hook titles, a song-choice aid, format templates, loops): wait for the first milestone or the film look work.
- **Splitting `simulate.ts`:** not until it blocks a change.
- Not doing: platforms meant for rolling (Rails roll; it would undo that rule for no new shot), a Pattern from a repeated phrase (repeats already come out 75 to 80 % alike), sections of a song as input (dropped by the owner), a recommended pick in the dropdown (facts and ordering instead).
