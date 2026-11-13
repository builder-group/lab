# UX Review

How a UI round is judged. Match the test to the change: a small fix gets a quick look at that spot.

## Tasks

A first-time user who knows Figma or GarageBand should finish each without help. Note every hesitation and wrong click.

| Task | Target |
| --- | --- |
| Open an example and play it | 10 s |
| Pause, scrub to a note, step to the next note | 10 s |
| Add a marble to an empty project | 15 s |
| Place a platform on a note's dot and hear its note | 15 s |
| Draw a curved rail and adjust one handle | 30 s |
| Add a Zigzag over the next eight notes from the bar's dropdown | 15 s |
| Change Gravity | 10 s |
| Switch to Film, apply a theme, export a Draft film | 60 s |

## Check

- Every action undoes, Escape cancels any gesture, nothing commits on hover
- Every interaction has a reference app that does it the same way (Blender, Figma, Final Cut, Logic), or a reason why not
- One natural place per action; no duplicate buttons
- Hover every row and control, in light and dark, including every Layers row kind and long names. Nothing moves or disappears.
- Screenshots of the title bar and panels beside Xcode, Figma and Final Cut at the same scale: control height, weight, contrast, spacing, how much color

## Budgets

| Measure | Budget | Jingle Bells, two marbles built, production bundle |
| --- | --- | --- |
| Pointer to visual response while dragging, panning, zooming or scrubbing | 16 ms, never above 50 ms | 3 to 9 ms of main-thread work per frame at p90, 60 fps |
| Trajectory update during a drag | 100 ms, the last result kept on screen | held on screen; the release's run is current 85 ms after a turn at the median, 120 at p90 |
| Any click or key to visible feedback | 100 ms | 10 to 30 ms for a select, tilt, Undo, Redo, Play, the bar's step and accept; 50 to 85 ms between Track and Film |
| A hint's answer | 300 ms | a Platform 25 to 270 ms; at an open rest, in Node, a Switchback 0.25 to 0.5 s (1.8 s at a 2 s rest) and a Curved Rail 0.55 to 0.85 s miss it, nearly all of it the fit's short trial runs. The dropdown asks Platform beside them, so it isn't held up |
| Playback | 60 fps on a 60 s project | 60 fps, 3 ms per frame |
| Example open to first frame | 1 s | 0.34 s to a settled run |

The production bundle is what the desktop app loads, measured in headless Chrome over the developer hooks of a local build. The development server's React runs 3 to 5 times slower: there a select, tilt, Undo or Redo takes 60 to 150 ms and every edit is a long task of about 100 ms, so judge speed in the bundled app.

## From-scratch test

When a batch of work changes how someone builds or films something, a tester uses the bundled desktop app like a user, with no developer hooks and no examples: New Project, Import Song… with `fixtures/jingle-bells.mid`, build the run with clicks and keys, then Film: pick a look, add decor, a shot and a title, export a Draft and watch it. Record every stall, wrong turn and time per step. The same film made through MCP is the benchmark for the agent path.
