# Progress

Where the build stands today. Update this page in place; it stays about a page, and git keeps the history. How to run the app and each check is in [architecture.md](architecture.md), Running and checking; how a person makes a short, in [ux.md](ux.md), Making a short.

## Current state

The app is trimmed and waiting for the owner's test against a to-do list.

- **Track:** marbles, songs, notes and Backing; Platform, Rail with its Layouts, Tunnel, Windmill and Bowl. Next, Build Entire Track, Rebuild From Here and one Fix. A run is hops from stored hand-overs, so edits stay local. Problems are physics only.
- **Patterns:** Zigzag and Staircase over notes, Curved Rail and Switchback on a rest, checked before they're applied; Groups and Flatten. Build Entire Track places them where they fit and keep the marble near its line.
- **The bar** builds note by note on `propose` and `acceptProposal`: Next is Build Entire Track's step at the note with what's behind held (`nextBuildStep`); agents use `build.propose` without a kind and `build.accept`. Guide lines show on the wall (an agent sets them; no editing UI yet), with the runs and hitboxes as Overlays.
- **Film:** themes, skins, Lights, Wall, Camera with shots, titles on the screen, Decor with Text, Arrays (Line, Zigzag) and Scatters, the Themes sheet (each theme shown on this film by a Blender still, from the title bar), the Scene's Image (Exposure, Bloom), Packs (Starter, Studio, Neon and Christmas always there, each with an `AGENTS.md` agents get; others imported per Mac) with Themes, pickers and Insert headed by Pack, the app's look and Blender's background frames (View › Rendered Preview). Film's Problems are clear output mistakes only.
- **Export:** Draft and Final at −14 LUFS, true peak −1 dB, the melody 10 dB over the rest by default. Draft shows the film's look at 720p in about 3.5 to 4 minutes for the test week's 25 s films; Final takes about 1.9 s a frame on them, 22 to 24 minutes, once their mist, fog and halo assets have Shadow off, as the assets guide asks; as the agent built them, 3.2 and 5.5 s. `preview_frame` takes about a second in a scene of 4,600 objects. The Repeat Range exports alone from the sheet's Range row; the estimate scales the last film of that quality on this Mac by the scene's background render, and the time left follows the render's pace after its first frames.
- **Agents:** MCP only, connected from the Agent menu; no chat in the window. A small film over MCP takes 7 calls and about 2 min, Draft included. `get_state({ only })` and paged hits keep a long song's state small; `build.status` follows a build, and `build.track` answers within 4 minutes; `preview_clip` shows a stretch as a contact sheet of background frames with an MP4 in `agent/clips/`, `file.export` takes `from` and `to` and answers with the estimate, and `export.status` follows the export; Decor changes by ID, `removeHits` by range, updates name only what changes, and a wrong field shows its own shape.
- **Split into Parts:** an action on a recording, like Logic's Stem Splitter: its right-click menu, File and ⌘K split it into Vocals, Drums, Bass, Guitar, Piano and Other in a helper process on ONNX Runtime, with progress and Stop in a notice. The song expands into a lane per part, its waveform and the notes it suggests as read-only ticks by pitch, faint or in the color of the marble that plays them, with Mute and Solo for listening; Part notes select and hand over as MIDI notes do (1 to 9, Played By with None, a read-only note inspector), each played by one marble at most; Give Part a Marble hands them all to a new marble, and Remove Parts takes the parts away. Delete Marble makes a MIDI song's notes Backing again. Parts are kept in the package as AAC. The splitter downloads on first use, from an address that isn't set yet (architecture.md, release blockers); on this Mac it is in place.
- **Trimming a song:** dragging a song clip's ends trims it, like Final Cut's clips, non-destructively; a start trim ripples the song and everything tied to it earlier, so the film still opens on the music. Parts trim with their song. Backing outside is hidden and silent; a marble's notes outside stay in its run, silent, with the Outside the Song tip and Remove Notes Outside the Song. Trim Start and Trim End in the Song's inspector, `trimSong` for agents; playback, the soundtrack and Fit to Song play the trim.
- **Defaults:** platforms 3 cm by 13 cm as one body, 30 mm lens, Turn 95°, Tilt 0.56, Distance 55 cm, Sway 0, Gravity 0.25, Pegboard for a new project and the playground examples (Studio, with a Deep Glass marble, for Two Marbles and Christmas), column-paired skins, bold outlined captions. Why: references.md.
- **Markers and Triggers:** Markers on the ruler (M, drag, double-click to rename) that move with their song; every sync writes Triggers into Blender (`Hit · since` and the rest on holders and skins, each Marker's and Every Bar's on the Scene, the Events object), and On Hit reads `Hit · since`. Nothing in the app reacts to them yet: Reacting Decor and Reacts To come later.
- **Data:** `marble-project@7`, no migrations, since the app hasn't shipped. A marble has one color. Bodies carry no look: what pieces, marbles and Groups wear is `film.skins`, a body's own over its Group's over the theme's; Decor can move with a piece, a marble or the camera (Particles do).
- **Timeline:** 0 is the film's first frame. An import starts the song's first note at 0.5 s and releases each marble 0.5 s before its own first note; the Christmas example opens with its first sound at 0.5 s. Moving a song takes along a marble that plays only it, released before 0 if need be. A song's start moves only with what is tied to it.
- **Film length:** changes only when typed, dragged, fitted by Fit to Song (to the notes the marbles play), or set by the first song into a project without notes; a Bowl's catch and taps past the end stretch it and say so. Beside notes an import says which notes fall past the end.

## Verified

Each line names the commit it ran on; later commits may have changed what it checked.

- Trimming a song at `d1a37dbf`, 10 Nov 2026. In the browser build in headless Chrome: on First Notes the start edge's resize cursor, its drag with the chip "0:01.60 · 3 notes outside the song", the song rippled 1.6 s earlier with all 11 notes still on time, the Outside the Song tip and Remove Notes Outside the Song in the Song's inspector, and an end trim with Fit to Song; on the Jingle Bells render split into parts and replayed, both ends trimmed with the lanes following, Esc putting a drag back. The release gate passes but for `test:rust`, where the split helper's job test `a_helper_that_ends_without_a_word…` fails when run beside the others and passes alone and with `--test-threads=1`; no Rust changed. Unit tests 1428, every e2e file, `test:split`, `bindings:check`, `blender:check`, the build table 0 rows worse, 268 s against 257 s.

- Part notes selected and handed over like MIDI notes, one marble each, at `e4d4a6be`, 9 Nov 2026. In the browser build in headless Chrome, with the helper's split of the 34 s Jingle Bells render replayed: a time marquee in the Bass lane selected 11 notes ("Bass · Notes 6 to 16" in the inspector), a note's menu with Played By and None checked, 1 gave them to Marble 1 ("Marble 1 plays 9 notes · 2 skipped, too close to its notes", the ticks in its color), and one note's read-only inspector (Pitch G2, Time, Length, Part Bass, Marble 1). The release gate passes: unit tests 1417, every e2e file, `test:rust`, `test:split`, `bindings:check`, `blender:check`, the build table 0 rows worse.
- Part notes as read-only suggestions and Delete Marble keeping MIDI notes at `f541aac8`, 9 Nov 2026. In the browser build in headless Chrome, with the helper's split of the 34 s Jingle Bells render replayed: Drums, Bass and Piano lanes with faint ticks (127 beats, 88 and 56 notes), Give Part a Marble on Piano from the lane's menu (56 notes, Piano's ticks in the marble's color, Drums and Bass faint), and on Two Marbles, Delete Marble on Bass ("Deleted Bass. Its 7 notes are Backing now.", Backing ticks on the song's row). The release gate passes: unit tests 1404, every e2e file, `test:rust`, `test:split`, `bindings:check`, Blender, and the build table 0 rows worse, 255 s against 257 s.
- Split into Parts as a song action at `16c68e9c`, 9 Nov 2026: the debug helper split the 34 s Jingle Bells render in 28 s into Drums, Bass and Piano (127 beats, 88 and 56 notes; vocals, guitar and other silent and not kept), three M4A files of 1.9 MB in all. In the browser build in headless Chrome, with the host's split calls answering what the helper wrote: the hint, the song's menu, the progress notice, the lanes, Solo (playback hears only `piano.m4a`, the film the whole recording), Give Part a Marble (56 notes) and Remove Parts; the parts decode in Chrome to the recording's length, 0.1 ms from it. `pnpm test:split` on the committed clip: melody 0.91, bass 0.89, drums 0.98, each part an M4A. The release gate passes at `d76d5da2`: unit tests 1399, every e2e file, and the build table builds the same tracks as the baseline, 260 s against 257 s.
- Split into Parts at `ab72b625`, 9 Nov 2026, the release helper on 4 threads: the 34 s Jingle Bells render (piano, electric bass, drums) in 8.4 s, about 15 s a minute of song, 2.6 GB at the peak; each part 60 to 66 dB from PyTorch Demucs's, vocals, guitar and other silent. Notes against the MIDI within 50 ms: melody (Piano) F1 0.95, drums 0.996, bass 0.83 (extra notes where a held bass note sounds again; Python's Basic Pitch with the same cleanup on the same part gives the same notes). Two 7 s MUSDB18 samples in 3 s each: vocals 9.3 dB SDR against the true stems, bass 5.0 and 12.9; sung notes F1 0.74 and 0.77 against Basic Pitch on the true vocals. `pnpm test:split` on the committed clip: melody 0.91, bass 0.89, drums 0.98. The sheet's states as stills from the browser build; the split itself through the helper binary, not in the native window.

- Next as Build Entire Track's step at `800f40b4`, 9 Nov 2026, in Node on one thread (`.local/perf/next-step-timing.ts`, not committed), stepping Jingle Bells from nothing: one marble, 22 steps, a median of 0.28 s, 5 over 1 s, the slowest 3.1 s (a rest where the build weighs the Rail against the Switchback); two marbles, 20 steps, a median of 0.26 s, 5 over 1 s, the slowest 5.4 s (three Pattern checks before a Platform). The bar answered a Platform in about 50 ms and a rest in 0.2 to 4.7 s before. Every step but one fit; one two-marble note at 0:12 needs an earlier piece changed. The build table, all 16 rows, builds the same tracks as `scripts/build-table-baseline.json`, 258 s against 257 s; `build-track`, `patterns`, `fix-it`, `mcp-patterns` and `examples` e2e pass.

- Every check in Running and checking, one at a time, at `f7e7d133` (`test:rust` and `bindings:check` at `280625d1`), 8 Nov 2026, Blender 5.4.0 Alpha. All pass: unit tests 1252 in 61 s; each of the 12 e2e files alone, 48 tests in 381 s (`build-track` 260 s, imported Jingle Bells 115 of 115 on time, a Bowl for each marble, nothing touching); `test:rust` 68 tests and the ignored Blender round trip alone; `camera:check` to 0 mm and 0.016°; `blender:check` 146 assertions.
- `scripts/build-table.ts`, all 16 rows at `ef763de5` against `3bace9a2`, 8 Nov 2026: every row plays every note with 0 Problems, 257 s in all against 557 s. Two-marble Jingle Bells builds in one attempt at every Gravity, 45 s at 0.25 and 29 s at 0.3 where it took 6 and 3; the other 14 rows build the same track. `build-track`, `patterns`, `fixtures`, `follow-camera` and `gap-pieces` e2e and `camera:check` (0 mm, 0.018°) pass at `ef763de5`.
- `scripts/build-table.ts`, all 16 rows at `660fc2ac` against `54c98bf9`, 8 Nov 2026: every row plays every note with 0 Problems and builds the same track on both, 295 s in all against 354 s. The longest wait for a new note is 22 s, on Jingle Bells' melody at Gravity 0.35. Through builds of two-marble Jingle Bells and the long song's first minute, 93 979 runs resumed from checkpoints came out the same as runs from the release (`.local/perf/twin-check.ts`, not committed). `build-track`, `patterns`, `fixtures`, `performance`, `resume` and `gap-pieces` e2e pass at `660fc2ac`.
- `scripts/build-table.ts`, all 16 rows at `3293cae0` against `82624bc6`, 8 Nov 2026: every row plays every note with 0 Problems and builds the same track on both, 327 s against 296 s. `build-track`, `patterns`, `gap-pieces`, `fixtures`, `performance`, `resume` and `mcp-patterns` e2e pass at `3293cae0`.
- Editing speed at `63e3ce6c` on two-marble Jingle Bells, against every budget in [ux-review.md](ux-review.md). A press soon after opening now waits 60 to 100 ms, not 340 to 380 ms, for the soundtrack's warm-up.
- Fix on Jingle Bells at `b1d40421`: 4 Melody notes handed to Backing recover fully in about 5 s; with 6, Fix cuts 44 broken notes to 33 in about 17 s and says what's left.
- Titles and `blender:design` with the chosen look at `9aaa4500`; the film's look on Studio's defaults near the reference's numbers at `5b4cecbe`.
- Patterns on the reference's note times at `d8d9316f`: 58 of 58 on time at Gravity 0.5, nothing struck twice. On 638 ranges of the fixtures at `f26c7f7a`, none left a track worse (references.md).

## Not verified

- Themes' Blender stills in the native window: the sheet, hover, wearing a theme and Export This Look…'s Notes for Agents were checked in the browser build with the themes' own pictures standing in; that the worker renders each theme's still and puts the film's scene back, with the background job held meanwhile, is tested only by reading the code path. Import Pack… and Remove with AGENTS.md and references/ are covered by `cargo test`, not run through the app.
- Triggers in a Final film and with motion blur (checked in headless Blender at whole frames, and in Eevee stills), and an Attribute node reading a Trigger that animates in Cycles
- Round 3's bodies and skins in the running app: the Group's Skin row, Fit, the Decor panel's +, Moves With, the Layers nesting and Select Same Skin were checked by unit tests and headless Blender only, not by eye in the window. Making Decor move with a piece is the piece's Decor panel's + or an agent's `follows`; dragging Decor onto a body in Layers isn't built.

- The opening's push-in in motion: Jingle Bells opens at about 0.79 m and eases to 0.65 m by about 7 s, judged from numbers and stills, so `follow-camera.e2e` checks 10 cm/s only from 7 s on. If it reads too fast, lengthen `OPENING_ZOOM_EASE`.
- Fix and `build.propose` in the running app (tested in Node and with mocks)
- A Final film with today's presets, and a whole Final film at the default camera
- The bar in the native window (driven in headless Chrome only)
- Split into Parts in the native window: the song's menu driving the helper, its download from a real address, an MP4 video's sound in the waveform, and WebKit playing a soloed part in step with the recording (Chrome does)
- Native window: export through the sheet, the unsaved-example save panel, a covered window (music, playhead, export progress), the Playback and Track menus' single keys, Build Entire Track's time against Node's

## Known problems

- **Split into Parts:** a sung melody comes out about 70 to 80 % right, an instrument's 90 to 95 %, a bass's about 85 % with extra notes where a held note sounds again. The splitter's licence and where it downloads from block a release (architecture.md). A debug build (`tauri dev`) splits several times slower than a release one: 6.5 s of song took 9.7 s. Intel Macs can't split. Remove Parts leaves the parts' files in the package, about 20 MB for a 3-minute song, as Delete Song leaves its recording.

- **Build speed:** Patterns make Build Entire Track take 3 to 14 s on `reference-20` and Ode to Joy, where it took under 4 s: each Pattern is checked against the whole song, about 1.4 s a question. Over the whole table it's faster, from fewer start-overs.
- **Long songs don't finish:** Build Entire Track on the 204 s two-marble song (690 notes, Gravity 0.25, `.local/perf/long.marble.json`, not committed) stops by the stall rule at 1:17 after 375 s, 256 notes on time and 4 Problems, where it stopped at 1:09 with 229. At the 2 s rest at 0:57 no gap piece keeps the 0.25 m pace limit; Switchbacks with turns 3.5 cm apart come to 0.27 m at best there, and closer still hold the marble when its note comes, so after backing up it takes a 3-turn Switchback 0.37 m off, with its tip, rather than a Platform's 3.7 m fall. The 4 s rest at 1:05 then builds with a 5-turn Switchback 0.16 m from the pace. What stops it is the 2 s rest at 1:17, where every Switchback and Rail crosses the marble's earlier path or the other marble's. A search costs about the same through the song, as trial runs go on from a checkpoint before their note: 0.45 s in the first 20 s and 0.7 to 0.9 s from 20 to 80 s. Searches past a marble that fell out cost about 1.4 s, as each trial runs its fall again.
- **Pattern checks are slow when they don't fit:** 5 to 20 s on built Jingle Bells for 8 notes, over 90 % of it short physics runs searching tilts. A stretch that plays first time takes 0.2 s. The dropdown's Pattern rows can take 16 s to answer.
- **Hints for a rest miss their 300 ms:** at the open rests of two-marble Jingle Bells, in Node, a Curved Rail answers in 0.55 to 0.85 s (2.8 s when it refuses) and a Switchback in 0.25 to 0.5 s (1.8 s at a 2 s rest), 85 to 90 % of it the fit's 100 to 660 short trial runs; a Platform takes 40 to 240 ms. The dropdown asked them one after another, so Platform read Checking… for about 1.4 s; it now asks Platform beside the Patterns, the Patterns cheapest first, and a note keeps its answers while the track stays the same. A Switchback still waits for the Curved Rail asked first, about 1 s in all. Not measured in the app.
- **Patterns at the default Gravity 0.25** refuse more on a built track and on fast uneven rhythm; Staircases fit 11 of 42 on built two-marble Jingle Bells and a Curved Rail about half the time (references.md). Bounce sets a drop aim, so bars still vary; median tilt is about 29° at Gravity 0.5. Dense and flat Zigzags don't come together (references.md, Measured limits). A recreation of the reference scores about 7.5 of 10, with fewer pieces per frame, a spacing limit.
- **Back on Rail:** a marble bouncing off a note's platform back onto the rail it left and rolling on it shows on both pieces as a tip outside the Problems count. It reads the marble's path rather than Rapier's contact reports, which counted 5 to 9 per Jingle Bells build, nearly all a pass within 2 cm of a rail or a graze of its end; the build table's 16 builds now leave 1, a Switchback at Gravity 0.3, and Jingle Bells' fixture none. Refusing it in the verdict lost a note or left a second strike, and took twice as long.
- Build Entire Track and Patterns land without the edit rule's chain (`landWorkedOut`); nothing in Next steps changes that.
- Build Entire Track on Jingle Bells passes on its first release position at Gravity 0.25, where other settings needed the second: one song's luck, not a fix.
- Build Entire Track on Jingle Bells' melody alone at Gravity 0.3 gets 41 of 51, where plain placement gets 51 (references.md).
- Build Entire Track after a Pattern in the middle of a bare song names the notes before it instead of moving the release back.
- Fix on two-marble songs recovers less at 0.25: over 2 to 8 notes on Jingle Bells, 2 of 7 fully and more broken hits on 3. One-marble songs recover every time.
- The bar's Next lands what `propose` offers even with a fault, saying so in a notice; 2 of 26 on Jingle Bells' Melody.
- With two marbles at Gravity 0.3 to 0.5 the camera frames a little wider (0.70 to 0.72 m against 0.62 to 0.66). At 3 s and 30 s of Jingle Bells the bass touches the frame's edge for a frame or two.
- `long-gap` has a marble passing through a skin, a real Problem in that fixture.
- Fixtures keep 15 cm deep bars, where new pieces stand 13 cm out, and all but Jingle Bells and `staircase` keep 9 cm long ones, reading as wide slabs.
- Applying a Pattern can still zoom the wall out a little (17 % to 11 % on Jingle Bells), from something other than the reveal.
- A drag's chip can run past a narrow wall's edge at 1280 px. Dragging a platform on a fresh Pattern's flattened pieces named its Undo step Change Marble.
- Dragging a platform off its dot lands through its own settle from the project as it was, so the drop's run comes 60 to 220 ms after release and can differ from the preview.
- A 7-Group run takes 24 s with nothing moving on the wall.
- No Problem for a missing asset: only Blender knows, and only while open.
- The 204 s, 776 piece performance song was built on capsules and doesn't open under `marble-project@7`; it needs building again before its numbers mean anything.
- Switching Track and Film rebuilds Film's app look or the wall each time, 50 to 80 ms in the bundle.
- The app's look shows no theme, so a film's theme shows only once Blender's frames are rendered. Cat's-Eye reads weakly on a platform of its hue.

## Next steps

Playground projects and Jingle Bells are the test ground throughout.

1. The owner tests the trimmed app; fix what the test finds.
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
