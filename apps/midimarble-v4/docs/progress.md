# Progress

Where the build stands today. Update this page in place; it stays about a page. Git keeps the history. How to run the app and each check is in [architecture.md](architecture.md), Running and checking; how a person makes a short, in [ux.md](ux.md), Making a short.

## Current state

The app is trimmed and waiting for the owner's test against a to-do list.

- **Track:** Marbles, Song, notes and Backing; Platform, one Rail with Layouts (Drawn, Curve, C, Chain, Switchback), Tunnel, Windmill, Bowl. Next, Build Entire Track, Rebuild From Here and one Fix. A run is hops, each from a stored hand-over; edits stay local (`building/edit-rule.ts`). Problems are physics only.
- **Patterns:** Zigzag and Staircase over notes, Curved Rail and Switchback on a rest, checked before they're applied with a hint on the wall and a verdict per note, Groups and Flatten. Build Entire Track places them where they fit and keep the marble near its line, steered by a marble's Auto Build.
- **Film:** themes, skins, Lights as layers, Wall, Camera with shots, titles, Decor with Scatter, Packs, Draft Preview and background Blender frames. Problems here are clear output mistakes only: a marble out of frame, a screen title wider than the frame.
- **Export:** Draft and Final, each at −14 LUFS with its true peak at −1 dB. The film's first frame is 0 on the timeline, and the sheet shows it. The melody plays 10 dB over the other parts by default.
- **Agents:** MCP only, with Connect in the Agent menu. No chat in the window. A small film over MCP takes 7 calls and about 2 min, Draft included.
- **Builder core:** one verdict, `propose` and `acceptProposal` with `build.propose` and `build.accept` for an agent, and a guide line per marble that only an agent can set, shown on the wall in Track as a quiet dashed line in the marble's color, straight down from its release by default; it has no editing UI yet. Overlays in the wall's corner group and the View menu toggle it, the runs and every piece's hitbox. Build Entire Track and Fix stay their own searches.
- **The bar:** floating at the bottom of the wall on those same two calls: Where and What with the status mark, a hint on the wall, Enter accepts and moves on, a dropdown checked when it opens. It replaces the contextual bar, the wall's Add chip, the inspector's Add Platform, Pattern tiles and Pattern…. Agents place through `build.propose` and `build.accept`, the bar's own calls; `build.next` is the person's.
- **Defaults:** platforms 3 cm long and 15 cm deep as one body, 30 mm lens, tilt 0.54, Turn 225° (above and to the left), distance 48 cm, Gravity 0.25, Brass with a Deep Glass marble, a Zigzag's second column in its partner skin, captions bold white with a dark outline. Why: `references.md`.
- **Data:** `marble-project@6`, no migrations, since the app hasn't shipped. A marble has one color, its `labelColor`.
- **Timeline:** 0 is the film's first frame. An import releases the marble at 0 and starts the song at 0.5 s, so a new Jingle Bells opens with its first sound at 0.5 s. Jingle Bells' example has it at 1 s, from its long start rail. The Camera sits above the Song, so marbles sit under their song. A marble's row shows the song its hits move with and a ring for its start, which drags in time.

## Verified

Each line names the commit it ran on. Later commits may have changed what it checked.

- `scripts/build-table.ts`, all 16 rows at `a87cbbe3` against `8f86f40e` on 8 Nov 2026: every row plays every note with 0 Problems on both; 521 s in all against 945 s; Jingle Bells gets 8 to 15 Zigzags, 0 to 3 Staircases and 3 to 10 Curved Rails per build, `reference-20` 6 Zigzags, Ode to Joy 2 to 5; the marbles stay closer to their lines on 10 of 16 rows and further on 6 (by 0.1 to 1.5 cm). `build-track`, `patterns` and `fixtures` e2e pass at `a2c42715`.

- Every check in architecture.md, Running and checking, one at a time, at `f7e7d133` (`test:rust` and `bindings:check` at `280625d1`, which changes only docs and an MCP guide), on 8 Nov 2026 with Blender 5.4.0 Alpha. All pass:
  - `typecheck`, `lint`, and `test`: 1252 tests in 148 files, 61 s
  - `test:e2e`, each of the 12 files alone: 48 tests in 381 s, `build-track` the longest at 260 s. It builds the imported Jingle Bells at the default Gravity 0.25 to 115 of 115 notes on time with a clean preflight, a Bowl for each marble, nothing touching and every platform struck once. `follow-camera` skips its 3 comparisons with Blender until `camera:check` has written its dumps; run again after it, 13 of 13 pass.
  - `test:rust`: 68 tests, 2 ignored; the ignored Blender round trip (`background_worker_round_trip`, `-- --ignored`) passes on its own. `bindings:check`: the bindings match.
  - `camera:check`: `zigzag`, `reference-20` and `jingle-bells` match Blender's bake to 0 mm and at most 0.016°. `blender:check`: 146 assertions.
  - `scripts/build-table.ts`, one song per run: every row plays every note with 0 Problems. Jingle Bells 51 of 51 with one marble and 115 of 115 with two at Gravity 0.25, 0.3, 0.35 and 0.5, two marbles taking 40 to 379 s, the longest at 0.25, and the camera 0.62 to 0.81 m away; `reference-20` 48 of 48 and Ode to Joy 47 of 47 with one marble, each under 4 s. Jingle Bells took 807 s in all.
- Editing speed at `63e3ce6c` on two-marble Jingle Bells, in headless Chrome on the production bundle and the development server: every interaction in [ux-review.md](ux-review.md), Budgets, against `8f86f40e`. A press 0.75 s after opening waited 340 to 380 ms for the soundtrack's warm-up and now 60 to 100 ms; a turn's release comes current at 85 ms at the median against 100 to 270 before, the run-to-run spread being larger than the difference. Typecheck, lint and the unit tests (1254) pass, and each of the 12 e2e files alone: 48 tests and 3 skipped, `build-track` 262 s.
- Fix on Jingle Bells at `b1d40421`: 4 Melody notes handed to Backing recover every note in about 5 s; with 6, Fix cuts 44 broken notes to 33 in about 17 s and says what is left. Over 2 to 7 notes it recovers two counts fully and comes out worse on two, which it says.
- Titles at `9aaa4500`: a white wall title and a white screen title in Eevee stills on the Christmas wall. The wall title reads, with less contrast than the screen title.
- `blender:design` with the chosen look at `9aaa4500`.
- The film's look against the reference, on Brass's defaults, at `5b4cecbe`: gold, wall, marble and scroll energy near its numbers (`references.md`, Look).
- Patterns on the reference's note times at `d8d9316f`: 58 of 58 on time at Gravity 0.5 with no Width asked, nothing struck twice, no rolls or touching pieces, on a fresh run. On 638 real ranges of the fixtures at `f26c7f7a`, how often they fit, and that none left a track worse (`references.md`).

## Not verified

- The opening's push-in watched in motion: Jingle Bells opens at about 0.79 m and comes to about 0.65 m by about 7 s. It's one eased move, judged from numbers and stills, so `follow-camera.e2e` checks 10 cm/s only from 7 s on. If it reads as too fast in a film, lengthen `OPENING_ZOOM_EASE`.
- Fix in the app, through the worker: the e2e tests call it in Node
- A Final film with today's Draft and Final presets, and a whole Final film at the default camera
- The bar in the native window: driven in headless Chrome with the pool of workers, not in the desktop app. `build.propose` in the running app: unit tests with mocks and Node only
- Native window: export through the sheet, the unsaved-example save panel, a covered window (music, playhead, export progress), and how the Playback and Track menus show a single key
- Build Entire Track in the native window against Node's time, read from `get_state.lastBuild.seconds`

## Known problems

- Build Entire Track with Patterns takes 3 to 14 s on `reference-20` and Ode to Joy, where it took under 4 s: each Pattern is checked against the whole song, about 1.4 s a question. Over the whole table it's faster (521 s against 945 s), mostly from fewer start-overs. With two marbles at Gravity 0.3 to 0.5 the camera frames a little wider (0.70 to 0.72 m against 0.62 to 0.66).

- Build Entire Track on Jingle Bells goes through on its first release position at Gravity 0.25, where other settings needed the second. That is one song's luck, not a fix.
- At the default Gravity 0.25 Patterns refuse more on a built track (Zigzag 112 of 144, against 132 at 0.35) and on fast uneven rhythm (17 of the reference's 58 notes, all at 0.35). `references.md` has the table.
- At 3 s and 30 s of Jingle Bells the bass touches the frame's edge for a frame or two, half hidden at 3 s. A 9 % wider duet frame would clear it.
- Fix on a two-marble song recovers less at 0.25: over 2 to 8 notes on Jingle Bells it recovers 2 of 7 fully and leaves more broken hits on 3, against 3 of 6 fully and none worse at 0.5. A result with more broken hits doesn't land. One-marble songs recover every time.
- `long-gap` has one marble passing through a skin, a real Problem in that fixture
- A marble that bounces off a note's platform back onto the rail it just left shows on both pieces as Back on Rail, "Melody bounces back onto Rail 4" with Fix, but outside the Problems count, since Build Entire Track doesn't avoid it: 1 to 9 per Jingle Bells build. Refusing it in the verdict, and in Auto place for the note after a rail, each lost a note or left a second strike on imported Jingle Bells, and took twice as long
- Fixtures keep their 9 cm long bars, so they read as wide slabs on 15 cm posts; bars built today are 3 cm. Example stills aren't regenerated
- Applying a Pattern can still zoom the wall out a little, seen from 17 % to 11 % on Jingle Bells; the reveal itself keeps the zoom, so something else moves it
- Patterns fit far less often as Staircases on two-marble songs (11 of 42 on built Jingle Bells), and a Curved Rail on a built song about half the time (`references.md`). A check takes 5 to 20 s on built Jingle Bells for 8 notes that don't fit first time, in the Pattern worker, with the ghost and "Checking the whole song…" showing: over 90 % is about 1100 to 4250 short physics runs searching tilts, not the whole-song check. A stretch that plays first time takes 0.2 s.
- The bar's Next lands what `propose` offers even with a fault, and says so in a notice. On Jingle Bells' Melody 2 of 26 pieces have one.
- Build Entire Track on Jingle Bells' melody alone at Gravity 0.3 gets 41 of 51 with 5 Problems, where placing plain pieces with no going back gets 51 of 51 with 2. See `references.md`.
- Build Entire Track after a Pattern in the middle of a bare song names the notes before it in its attention list instead of moving the marble's release back; a Pattern on them does move it.
- Patterns: Bounce sets a drop aim, so bars still vary. Median tilt is high at Gravity 0.5 (about 29°, about 16° at Gravity 1). Width 16 cm leaves many problems. A run with 7 later Groups takes 24 s with nothing moving on the wall.
- Dense and flat Zigzags don't come together: at the default Gravity bars tilt about 26° at the reference's density, against its about 10°; flatter bars need more Gravity and fall further per note (`references.md`, Dense and flat). The recreation of the reference on its own hits scores about 7.5 of 10 with the camera from above, Deep Glass, column pairs and outlined captions; frames still hold fewer pieces than the reference's, a spacing limit.
- A drag's chip can run past a narrow wall's edge, seen cut off at "Goes 1.5 cm: the marble" at 1280 px. Dragging a platform on a fresh Pattern's flattened pieces named its Undo step Change Marble, not the move
- No Problem for a missing asset: only Blender knows, and only while open
- The 204 s, 776 piece perf song was built on capsules and doesn't open: its file has fields `marble-project@6` no longer reads. Run as written in Node it plays 141 of 690 notes, and a whole run takes 20.7 s, nearly all in Rapier's step; opened past the check in the browser, an edit's run isn't current within 8 s and a zoom costs 41 to 53 ms per frame. It needs building again before its numbers mean anything
- Hints for a rest miss their 300 ms: a Curved Rail answers in 300 to 650 ms and a Switchback in about 6.5 s, its shape after 3.2 s. The dropdown opens at once but its Pattern rows can take 16 s to say whether they fit (the Pattern check above)
- Track to Film builds the Draft Preview again each time and Film to Track the wall, a 50 to 80 ms task in the bundle, 100 to 130 ms on the development server
- Dragging a platform off its dot lands through its own settle from the project as it was, not the preview's answer, so the drop's run comes about 60 to 220 ms after the release, and what lands can differ from what the preview showed: the preview counts the dragged platform as edited, the drop counts only the platform aiming at the dot
- Jingle Bells' fixture comes from today's Build Entire Track: every note on time and no Problems, but Melody bounces back onto six of its rails, a tip Build doesn't avoid yet. Build Entire Track's results and Patterns land without going through the edit rule's chain (`landWorkedOut`, architecture.md, Edits); no step in Next steps changes that
- Flat Light reads paler than Fast on the Christmas look. Draft Preview draws no lights, shadows or metal.
- Skin: Cat's-Eye reads weakly when the platform behind has its hue

## Next steps

Playground projects and Jingle Bells are the test ground throughout.

1. The owner tests the trimmed app; fix what the test finds.
2. A Final film of Jingle Bells
3. Films: Jingle Bells V4
4. **Last step and final validation:** recreate the reference short through the app. If the app can't do it, iterate on the app, not the one film.

## Decided, not built

- **Keys:** a gentle run with one key per note that lights as the marble rolls onto it, the note being the crossing. After the films unless the reference needs them.
- **Fixed assemblies** (a funnel, a showpiece) as a Track Piece from a Pack, Blender or an agent, and later Save as Piece from a Group. Its own speed-matching needs a test.
- **More Patterns:** C and Chain.
- **Garland** for Jingle Bells, as a Blender object

Parked: Start and End handles, rail-based looping, lights on the canvas and a light's timeline row.

## Ideas

Every idea from the owner, research and reviews, with where it stands.

- **Overlays**, like Blender's: built for the guide lines, the runs and hitboxes. A tolerance-tiers overlay waits for tiers.
- **Try another** for a stretch or a track: waits for tiers. `propose` gives one answer per kind: Auto place keeps the best of the angles that pass, and a Pattern's check stops at its first fit, so a second valid option means a new search in `building/`.
- **Tiers of closeness** (platinum to bronze, simple preferences within the best): waits for a ranking variant that passes the gate. Tiers came closest of the three tried and cost the most time.
- **The guide line in the UI**, edited by points like a Rail, as a band whose width is the tolerance, with a refit proposed on change and marks where it can't be followed: waits for the ranking result, since following the line is what the band would set.
- **Points on the line** telling an agent what to do there: waits for the guide line's editing UI.
- **Patterns along the line**, and Build choosing shapes by how closely they follow it: waits for a measured Pattern-first test on one marble. Jingle Bells' melody got 0 % by Pattern.
- **Platforms meant for rolling**: not worth it now. Rolling on a platform is a Problem and Rails roll, so a new kind would undo that rule for no new shot.
- **A Chain for long rests**, or one Curved Rail with as many turns as the rest needs: waits for C and Chain as Patterns (Decided, not built). The Rail's Chain layout exists for hand placing.
- **The marble small in view** as a tip: waits for its threshold from the reference films, after the first milestone.
- **Export loudness** as a Normalize setting with a target: waits for the next export round; no new settings this round. Export uses −14 LUFS today.
- **Sections of a song** as input: dropped by the owner.
- **A recommended pick** in the dropdown: dropped; facts and ordering instead.
- **Hold to run through notes, building while the song plays**: waits for the first milestone. It needs `propose` answering while audio plays.
- **Picking 30 s of a long song**: waits for the import sheet's next round. Today the song is moved and the length set by hand.
- **Melody and bass swap, a second marble sharing the wall, bass columns**: wait for the second-marble step.
- **A Rust engine**: waits for a measured test showing the simulation is what makes a press slow.
- **Measures of how a track looks**, such as closeness to a shape: only if the agent test shows a need.
- **A Pattern from a repeated phrase**: not worth it. Phrases choosing shapes is on the Not doing list, and repeats already come out 75 to 80 % alike.
- **Splitting `simulate.ts`**: not worth it until it blocks a change.
- **The recordings path**, a track built from a recording rather than a MIDI file: waits for the first milestone, which is measured on MIDI imports.
- **Film sections and scene presets**: wait for the film look work under way.
- **Viral features** (hook titles, a song-choice aid, format templates, loops): wait for the first milestone's 30 s short.
