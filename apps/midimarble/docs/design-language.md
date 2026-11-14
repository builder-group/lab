# Design Language

MidiMarble should feel like a native Mac app people already know how to use. When a pattern exists in an established app, use it instead of inventing one. Innovation belongs in the musical track building, not in basic controls.

Blender is the main interaction reference, because the film is finished in Blender and the app should feel like a friendly front end to it. Surfaces follow Apple Photos and native macOS, with the yellow accent. No reference is copied one to one.

| App | Patterns to borrow |
| --- | --- |
| Blender | Outliner, dope sheet, properties, modifiers and Apply, Adjust Last Operation, keyframe vocabulary, shortcuts |
| Figma, FigJam, Paper | Canvas navigation, selection, scrubbable fields, layers, inspector, tool rail, Insert |
| Logic Pro, GarageBand | Lanes, playhead, transport, piano roll, Space to play |
| Final Cut Pro | Inspector, clips on a timeline, background render, proxy playback |
| Linear, Raycast | Command palette, keyboard flow |
| Xcode | Start window with templates, issues, Fix-its |

Names and strings follow [words.md](words.md), which takes precedence over wording here. What each control does is in [ux.md](ux.md).

## Rules

**One natural place.** Every action has one place. An action that lives in + or a menu gets no extra button beside it; a new control has to earn its place against what it adds to the screen. Before adding anything, ask whether the app must do it for every project or it is one project's content. Content is an asset made in Blender or by an agent, delivered in a Pack. Power users go to Blender.

**Layers hold everything in the scene,** like Blender's Outliner; settings that aren't things (Gravity, Format) stay in the Scene. An empty selection is the Scene, so nothing stays stuck on a selection. Selecting a layer anywhere selects it everywhere.

**The timeline holds what changes over time,** like a dope sheet. A light gets a row only once it animates; Decor and pieces have none.

**Each layer owns its settings** in the inspector. The inspector doesn't repeat rows and keys: Delete, Duplicate and Hidden live on Layers rows, menus and keys.

**The app decides physics; looks are free.** Pieces have a Hitbox, which a marble touches, and a Skin, which never changes it. Decor never collides. Track sets a piece's Shape and a skin follows it however large. Everything placed in Track is a piece; everything added in Film is Decor.

**Problems are physics in Track and clear output mistakes in Film. Taste is never a rule.** Track: touching, a double bounce, rolling on a platform, passing through something, with the real skin size. Film: a marble out of frame, a Text on the screen that doesn't fit. A long free fall is a tip. Problems get built out, so correct tracks are easy. No hard-coded taste and no silent clamp: asked values are kept, or the app says why not. There is no look score.

**Patterns are like Blender modifiers, Flatten like Apply.** Group for Collection, Array with Fit Length for bar Patterns, Curve for rail Patterns, Adjust Last Operation for the inspector. A live Pattern's pieces can't be edited one by one, so there are no overrides of place or shape and no hand edits to lose; a piece reached inside it, like a Figma instance's child, changes only its look in Film. It is checked before it's applied, and what doesn't fit changes nothing and offers what does. Patterns are optional shortcuts; by hand stays first-class. Taste comes mostly from Patterns, since every user's differs.

**Themes and Packs.** A Theme is the whole look and only restyles what is there: it never adds or removes anything, and has nothing to edit. Hand changes live on the layers, each with its reset; a value not changed reads gray, and only the Skin row says "From Studio". A Pack is only the file that brings themes, skins and Decor: the ones MidiMarble comes with are always there, others are imported once per Mac or made on it. Themes, skins and Insert sit in one grid of tiles by Pack, Starter first, each tile's box naming its Pack. The Scene's **Theme** row is the one place to choose a look, a picker like Keynote's theme chooser whose tiles show this film; **Packs** is the one place for Import Pack… and New Pack…, and only a Pack made there changes. Skins are named for what they are, free of themes. Seasonal content is a Pack.

**One Insert.** + in the tool rail (⇧I) holds what you place on the wall, in both workspaces; the + beside each Layers heading and atop the timeline's column adds a layer. Every + opens **one Add menu**, like Blender's ⇧A: one list (`studio/add-menu.ts`) filtered to the workspace and the place, kinds apart by separators, a family of one thing in a submenu (Array ▸ Line, Zigzag), and the menu bar's Insert lists the same. Skins are chosen in floating pickers from the inspector, in the same panel; themes in the Themes sheet. Nothing opens in place.

**Familiar, native, canvas first.** System font, menus, light and dark. Little text: explanations sit behind a ? or in a tooltip, never as prose in a panel, and only where a concept needs explaining. Every frequent action has a key and can also be done by dragging. Timing and stale previews are always visible, never behind a check button.

**Agents are collaborators.** The person's own AI app is the chat; the window shows no chat panel (Agents).

## Window

The layout, after Paper, is the same in Track and Film; only the contents change:

```txt
┌──────────────────────────────────────────────────────────────────────────┐
│ ● ● ● [◧] [⌂] [Track|Film]   Song  [▦] [◉ Blender] [✦ Agent] [Export Film…] [▭] [◨] │  title bar
├───────────────┬──┬──────────────────────────────────────┬────────────────┤
│ Layers        │ ▸│                          [⊙ ▢ ◫]    │ 100% ⌄         │
│  ◇ Scene      │ ✋│                                      │ Scene / Piece  │
│  ♪ Song       │ +│                canvas                │ sections       │
│ ▾● Melody     │  │      (pegboard or Blender preview)   │                │
│    ▭ Platform │  │                                      │                │
│ ▾▢ Track Pieces│  │  [◀ 12 / 51 ▶ | Add Platform ↩ ▾ | ◆]    │                │
│ ▸▣ Camera     │  ├──────────────────────────────────────┴────────────────┤
│               │  │        ⏮ |◁ ▶ ▷| [0:12.40  0:35.00]     − ━○━ + ⇆  │  transport
│               │  │ Layers │ ruler · playhead · Song, marbles, Camera   │  timeline
└───────────────┴──┴─────────────────────────────────────────────────────────┘
```

- **Title bar:** no tab strip. The Track and Film switch (⌘1, ⌘2); the tab you're not in carries a neutral count of its problems, like Mail's, so the bar's accept stays the one color while building. The title is centered like a macOS document window; a saved project autosaves, so it shows no edited dot, and a failed save shows a red "Not Saved". On the right, in Film, Packs, then Blender, Agent and **Export Film…** in one secondary style like Final Cut's Share; Export Film… is the only export button and carries a progress ring while the sheet is closed.
- **Sidebar,** translucent like Finder: **Layers**, drawn like Figma UI3's layer list. Its trailing column holds only information: problem badges (worst first), each issue on one row as Xcode's issue navigator lists it, so the red marks match the summary's count (one about two pieces marks the first it names), and a marble, Pattern or Group, open or folded, with the worst of its pieces; a linked piece's or shot's time; the eye and lock appear on hover in reserved space, so nothing moves. A note selected anywhere opens its marble and Pattern and scrolls to its piece. The foot shows the build's short commit.
- **Tool rail:** Move and Hand, then Insert (+).
- **Canvas:** nothing floats over it but feedback and the floating bar; Snap, Keep in View, the zoom, Overlays and the views sit in one corner group at the top right, Overlays beside the views as in Blender's viewport header. Film's corner holds Overlays beside the shading switch, Solid and Rendered.
- **Timeline** across the bottom, fitting its rows up to about a third of the window.
- **Sheets** drop from the title bar as macOS sheets; Return runs the default button and Escape cancels.
- **Start window,** like Figma's and Xcode's start: a sidebar of actions, then **Recent** and **Examples** as the same compact rows, as Finder lists files: an icon, the name and one quiet line (a recent project's folder and when it was opened, an example's one-line description). An example's icon is a small portrait still of its run rendered in Blender (`public/examples/<id>.jpg`), so the examples stay in reach without taking the window from Recent. A song dropped on the window starts a project; nothing says so at rest but Import Song…'s tooltip, and a dashed box covers the window while a file is over it, as on a macOS document window.

## Inspector

The inspector follows Figma UI3's properties panel: a header with an icon tile, the name (click renames), the type or tie below it on one line, ending in "…" when too long and never an explanation (that goes in its tooltip or here), and the bar's status mark on the right, whose click opens the bar's popover below it with the status, its reason and the fixes; sections with flush-left titles that collapse, remembered per section; fields on one two-column grid with their label inside (X, Y, ∠ or a short word such as Length) and the full name in the tooltip. Sections run Position, Shape, Appearance, then the rest such as Physics and Plays (words.md).

- **Piece:** Position (Lands At on a platform that plays; X and Y dimmed while it follows its note), Shape with its fine values in sub-panels by domain (words.md, Piece settings), the collapsed Physics, then the tie as one row that selects what it's tied to, with Detach as an unplug glyph, as a chain means only a Song link. The mark shows timing or a Rail's problem, and its popover offers Fix; a ride that goes as it should is a fact in the subtitle. Several pieces show shared fields with Mixed. In Film a piece shows Appearance.
- **Pattern:** a live Pattern's own settings, like Blender's Adjust Last Operation and Array modifier, scrubbing from their labels: in Track Width and Hop Height, Tilt Limit in the Limits sub-panel, then Depth under Shape; for Decor an Array's Layout, its items, Count, Width, Height and Scale, or a Scatter's items, Density and Scatter Again. Its items aren't edited one by one until Flatten. In Film a Pattern or Group also has its own Skin row. A piece reached inside a live Pattern shows as a piece with "Part of Zigzag" in its subtitle and its Position, Shape and Physics greyed, each saying why in its tooltip
- **Several notes:** "4 notes", the worst status as the mark, a row per note with its status and what stands on it, then Played By
- **Rest:** "Rest · 2.0 s", then Filled By: what fills it, or Empty with the bar's own accept beside it
- **Note:** Pitch (a note name with a semitone stepper that plays the change), Velocity and Time; Played By with Marble (each marble and None, the same field for every note), then Song, where Song None is the marble's own
- **A part's note:** the note inspector read-only, as Song's Tempo and Meter are: Pitch, Time and Length as readouts, then Played By as a song note's: Marble, Part (the part it comes from) and the marble's note as a link. Only Marble changes anything, the same hand-over as the note's menu and 1 to 9
- **Marble:** Sound once it has notes that play; in Track Timing (Release, with Song in the Song Tie sub-panel) and Position (X, Y), whose rings drag on the row and the wall. Its color is chosen on its row; its film look in its Skin.
- **Song:** the file (a click chooses another), Starts At, Trim Start and Trim End with a reset on the section while trimmed, tempo and meter when known, then Backing with its Sound; the Outside the Song tip is the header's mark
- **Camera:** its **Follow** panel, Follow Marbles with Distance, then Turn, Tilt and Sway in the Orbit sub-panel, the framing problem at the playhead as a row with the status mark and Fix, like Xcode's issue navigator. Fix adds a Wide shot over the problem and keeps it only when that clears it; otherwise it takes it back and says the track needs a look. In Film the Camera row in Layers and its timeline header carry the same mark
- **Wall:** in Track only its header, "Plain Pegboard", as Track always draws it; Skin and its one color, **Color**, in Film. **Light:** Side and Height under Position, Color and Strength under Appearance; the Key Light's resets are per section
- **Decor:** Moves With, Position, Scale and Rotation, On Hit with its Pulse, then In and Out; a Text has one **Text** panel with its words, Place, Style, Size, Color and Plate; a Burst, Color Wash or Particles has one panel of its name, its % values scrubbing as Pulse's Amount does. The subtitle is what it moves with or its kind, else Decor
- **Scene** (nothing selected): the Theme row, Background (the room around the wall, a look of the whole film) and Format, then **Image** (Exposure, Bloom), in Film; Gravity in Track. The length is the transport's; Quality is the Export sheet's.

## Canvas

The canvas is open like Figma: every element is placed with its tool, moved by dragging and turned with its grip.

- **Move** (V) selects, drags and turns. A dragged piece follows the pointer every frame while the run re-simulates as a what-if. Every what-if says what it does beside the pointer: "Breaks 86 notes" in red or "Breaks no notes", also while an armed tool hovers a run before the click.
- **Dragging a platform that plays** keeps Plays, like Final Cut's connected clips: the chip reads "Plays Note 3 · C4" with the timing it would get, and a dashed ghost stays where it was; past 25 cm it reads "Detaches Note 3 · C4".
- **Drops attach** like Figma's snapping, with a chip saying what will happen: over a dot a platform links (accent ring on the dot), near a run any piece follows that moment, elsewhere it stays free. ⌥ drops free; the magnet in the corner, View › Snap and ⇧⇥ turn snapping off. Shift keeps a move on one axis and snaps rotation to 5°.
- **Tools** (Keys): Platform places a free platform, or an auto-placed one on a dot; Rail draws like Figma's pen; Windmill places free, or follows where a run is clicked. Insert (+) is a popover of tiles showing each piece's real default geometry; a click arms the tool, a drag drops the piece with the move rules, the piece or the Marble tool's ghost under the pointer as it goes.
- **Dots:** every note has the same dot, solid with a small outline ring: the marble's color while open, green on time, a little larger in red for a Problem. The next open dot and every dot that needs attention pulse; Reduce Motion stops it. Rest dots are diamonds with a dashed ring; dots outside the frame are red. Open dots win over pieces within 10 px; between a placed dot and a bar the nearer wins, a tie to the bar, so bars stay easy to grab. Zoomed out until a platform is under about 16 px, on-time dots step aside.
- **Hints are ghosts:** dashed, see-through, in their marble's color like Figma's one-color drop preview, so a hint never reads as an error; a rail's hint is one dashed curve, and over a rest it runs from the note before it into the rail and down to the next note's dot, in the marble's color. Red only for one that doesn't fit, still dashed at every zoom, so it never reads as built. They hide while an element is dragged.
- **Hover** outlines what a click would select, as Figma's does: a piece of a Pattern or Group outlines the whole Group, a sibling once inside it or a piece with ⌘ held outlines that piece alone, in 2D and 3D. Film's preview has no hover outline.
- **Selection** hugs a piece just clear of its edge, like Figma; a selected note's piece is outlined and its dot takes an accent ring. Several pieces take hairline outlines, so a range never outshouts the bar's accept. A Missed or Blocked note marks the piece that sends the marble there with a dashed red outline, as Xcode marks the line causing an issue.
- **Pieces** wear Pegboard's toy colors (ux.md, Themes and skins): each marble's swatches, rails and the Bowl the Silver Rail, plain wood when no marble plays them; a piece's own label color is only on its Layers icon. They keep a visible minimum size at any zoom, as marbles do. Pieces not yet reached keep full color; the run after the playhead is drawn quieter.
- **The wall** is one surface in every view: Pegboard's pale warm board with soft peg holes every 2.5 cm that grow with the zoom and fade out far away, the board Film and the render show.
- **The scene never follows the appearance.** Track's canvas (wall, pieces, marbles, runs, dots) and Film's preview in the app's look, which is Track's, look the same in light and dark, as a film does; only the chrome around them (sidebars, toolbars, the inspector, menus, popovers, the floating bar and the chips on the wall) follows the system, like Blender's and Figma's canvases. What's drawn on the scene (selection, grips, rail handles, hints, dots, Hitboxes) keeps the light look's colors in both (`.mm-scene` in `styles.css`), so it reads on the pale board.
- **Words on the wall are chips,** never text written on it: the drag chips ("Checking…", "Plays Note 3 · C4") and, at a note past what's built, "Note 31 · build up to here" in the same chip beside its dashed dot, to the right of the guide line so it covers neither. A chip is raised UI with the popover shadow, light or dark with the system, so it reads on the pale board in both.
- **Navigation:** two-finger scroll pans, pinch zooms, Space-drag pans. Projects open in the film-frame view; coming back from Film keeps the view.
- **Views:** **2D** and **3D** as words, like Apple Maps, and **Camera** as its icon. 3D is a free look around, like orbiting Blender's viewport. Camera is Blender's Camera view, dark beyond the frame; with the Camera layer selected a drag orbits. 3D and Camera show the app's look, select and play, and nothing drags. Film is always through the camera, in Blender's look where its frames are rendered and in the app's look where not (ux.md, Preview and export).
- **Overlays,** Blender's viewport Overlays: a toggle and a chevron side by side in the corner group, in 2D and in Film. The toggle hides the overlays its view draws and brings the same ones back, Blender's Toggle Overlays, pressed while any shows; in Track ⌥⇧Z does the same and the tooltip says Overlays with that key. The chevron's menu checks each one: **Guide Lines**, **Runs** and **Hitboxes** in Track, **Selection** and **Hitboxes** in Film. Selection is Film's only, as Blender's Outline Selected: the selection's outlines, the selected piece's hitbox, Made in Blender objects' dashed outlines and what an agent just changed; Track always outlines its selection. Guide Lines, Runs and Selection are on by default, Hitboxes off, the window's choice rather than the project's, shared by both workspaces and the View menu. Hitboxes outlines every piece in a thin neutral outline, like Blender's wireframe, dark with a pale halo so it reads on every wall, never the green of a note on time. The ring beside a selected piece is hollow on either wall and names itself on hover: Rotate, ↑ ↓.

### The floating bar

Centered at the bottom of the wall above the transport, like Photoshop Elements' Contextual Task Bar fixed in one place: one row with a raised surface that hugs what it holds with one even padding, like Figma's floating toolbars, yet holds steady. It stays centered and changes width at once, as a macOS toolbar does, never easing. Stepping from note to note doesn't move it: Where keeps room for the marble's widest note number, so ◀ and ▶ stay put; only a change of What, such as a rest or a Pattern, moves its ends, by half the change each.

- **Where** at the left, as tight as Figma's page counter, in tabular figures so 1 / 12 and 12 / 12 never jitter: ◀ 12 / 149 ▶, 8 notes, Rest · 1.0 s. **What** is a split button like macOS's pull-down with an action and Figma's: one rounded shape, the accept with the ⏎ keycap and its ▾ segment joined by a hairline, both in the same color, so the ▾ reads as more options for the same button. Each half darkens on hover and pressed, the ▾ staying darker while its menu is open; an accept outlined in red for a Problem carries its outline round the ▾. No Adjust group. On a live Pattern, **Flatten** is a word, like Blender's Apply.
- **While Next is worked out** the accept reads Checking… after the small spinner the timeline summary uses, in the accept's own color with its keycap dimmed, and the ▾ beside it opens at once. When Build's choice comes it names it ("Add Zigzag · 6 notes") and the bar takes the new width at once, centered, as any change of What does; nothing on the wall or in the button guesses before that.
- **The status mark** at the right end is a filled circle in the status color, like a macOS status light, never a square that reads as Stop or Record: green on time, red with "!" for a Problem, a hollow ring open, Xcode's amber triangle for a tip: two tiers like Xcode's errors and warnings, so amber only ever means a tip. One component draws it (`components/StatusMark.tsx`), the same in the bar, its Layers rows, the badges on the wall, the inspector header's mark and the timeline summary; the export sheet draws the same red circle and amber triangle. A click opens a popover above the mark, like Blender's report popover, with the actions; the wall glides so it never covers the problem.
- **When an accept lands a new problem** anywhere, the mark pulses once in the problem red as the summary takes the new count: one quiet place, no notice of its own.
- **The dropdown** is a menu above the bar with no check marks; each Pattern row is led by its shape and Platform by its piece icon. A row reads Checking… until answered: the quick rows, such as Platform, answer first and the Patterns fill in after, neither waiting for Next, and a note keeps its answers while the track stays as it is. One that doesn't fit is greyed with its reason and skipped by ↑ ↓; one that can be taken but lands a Problem keeps its color with its reason in red. Reasons name the note ("Note 12"), never its time. Build Entire Track stays last after a separator.
- **It hides** while playing, drawing, building and during any drag, until release.
- **It never hides what it describes.** The view keeps the selection whole above it, with the hint and where it sends the marble, panning at the same zoom. Readable means a default platform at least 28 px on screen, 25 px for the nearest note on each side; a smaller view zooms in to that and a closer one out only as far. Several notes or a Pattern fit whole and centered like ⇧2 while a platform stays 25 px or more; past that they open on the stretch that shows the most pieces whole, its top just under the corner group, or centered when it runs to the selection's end. A Zigzag whose first piece falls far from the rest opens on the rest. Zoom to Selection (⇧2) shows all of it.
- **No piece is cut at an edge.** A project opens at the same zoom, a platform 25 to 28 px at every window size, on its release under the corner group, framed again if the timeline takes its height after opening; a build's end does the same above its report. Wherever the view settles, each piece is whole, under the corner group's margin and above the bottom edge, or out of view, as Figma's ⇧2 and Blender's Frame Selected never leave one half on screen.

## Selection and editing

- Click selects, Shift-click adds, dragging on empty canvas draws a marquee, Escape clears. A click on a piece on the wall moves the playhead to its note, unless playing, so the piece is never shown ghosted.
- ⌫ removes, ⌘A selects all pieces, ⌘Z and ⇧⌘Z undo and redo. ⌘D duplicates, like Figma and Finder; it is Don't Save only while the save alert is open.
- Right-click selects what is under the pointer and opens a menu with the palette's commands and shortcuts, for pieces, dots, marbles, timeline notes and empty canvas.
- Numeric fields scrub from their label, like Figma, and show their unit. A typed value past a field's range is kept at its end, as Figma does, and a note under the field says the range for a few seconds, so a value never changes without a reason. A narrow field shortens its label, never the value or unit.

## Keys

| Key | Action |
| --- | --- |
| V, H | Move and Hand tools |
| O | Add Marble: the next click releases it |
| P, W | Platform and Windmill tools |
| B, U | Rail tool, or the same tool drawing a tunnel |
| ⇧I | Insert |
| T | Tap a note at the playhead in Track; Add Text in Film |
| Return, N | Accept what the bar shows and move on, or just move on; with nothing selected, open the bar where building goes on. A press before the answer waits for it ("×2" on the bar). Return finishes a rail. With nothing to accept Return goes to the start |
| Tab | Open the bar's dropdown; ↑ ↓ and Return choose |
| Escape | Close Insert, cancel a drag or rail, leave the tool, then clear the selection |
| M | Flip, while the bar offers it at the end of what's built; otherwise Add Marker at the playhead, as Final Cut's and Blender's M |
| A | Fix |
| ⇧N | Build Entire Track |
| ⇧M | Add Shot at the playhead |
| F | Keep in View |
| C | Repeat Range |
| ⌘0, ⇧1, ⇧2 | Zoom to 100 %, Zoom to Fit, Zoom to Selection |
| ⇧Z | The timeline's Zoom to Fit |
| ⌥⌘B | Flatten the selected Pattern |
| ⌘G, ⇧⌘G | Group Selection, Ungroup |
| 0, 1 to 9 | With notes selected, make them Backing or hand them to that marble |
| ⌘Z, ⇧⌘Z | Undo and redo, also from a focused checkbox or select; only text fields keep them for their text |
| ⌘N, ⌘O, ⌘W | New Project…, Open Project…, Close Project |
| ⌘S, ⇧⌘S | Save, Save As… |
| ⌘I, ⌘E | Import Song…, Export Film… |
| ⌘1, ⌘2 | Track and Film |
| ⌃⌘S, ⌃⌘I, ⌃⌘T | Show or hide the sidebar, inspector and timeline |
| ⇧⌘/ | Quick Help |
| ⌥ (held) | Drop free while dragging; break handle symmetry |
| ← → | The bar's ◀ ▶ while it shows; otherwise previous and next note |
| ↑ ↓ | Tilt the selected platform or the selected note's platform (⇧ 5°); in Layers, walk the rows |

One key has one meaning at a time: the editor that holds the selection takes it, so with notes selected 0 to 9 belong to them, like Logic's key focus.

## Timeline

- **Header:** the transport centered like Logic's control bar (Go to Beginning, Previous Note, Play or Pause, Next Note, Repeat Range; only the icon says Play or Pause, like Final Cut), a recessed LCD of the playhead time and the length, both typed into on click, then Final Cut's zoom slider and ⋯ (Zoom to Fit, Fit to Song, Audio Scrubbing).
- **Layers column:** the layers that change over time in the sidebar's order, with only a +. Headers stick to the left like GarageBand: a color chip, name and note count, and a chain mark with the song the notes move with. Mute and Solo stay quiet until the header is hovered.
- **Song rows** sit on a clip with a quiet tint that drags to move the song; a line in the same tint runs under the notes tied to it on each marble's row. A recording shows its waveform; a MIDI song its notes. The clip's ends trim it, like a Final Cut clip's: the resize cursor over an end, a bar in the clip's tint while hovered or dragged, and the drag chip beside the edge with its time in the file. A start trim keeps the edge still and slides the song and everything tied to it under it, as Final Cut's ripple does; what a trim hides isn't drawn, in the clip, its part lanes or the piano roll, and the lanes follow a dragged end live. A marble's note outside its song stays on the marble's row, dim as a muted one, and one a start trim moved before 0 has no place on the timeline.
- **Piano roll,** only a song's, expanding like Logic's, at most 240 px and scrolling inside, so the canvas and marble rows stay in view like GarageBand's editor. Its notes show who plays them: the marble's color, Backing gray.
- **Part lanes:** a split recording's disclosure opens a lane per part under it, as Logic lays out a Stem Splitter's parts, each as tall as a marble's row and indented past the song's disclosure: the part's icon, name and "54 notes" with Mute and Solo in the header, its waveform faint and the notes it suggests on top by pitch as thin ticks, the drums as short hits. Ticks are a gray at 45 % of secondary text; one a marble plays takes that marble's color, as in the piano roll, and a selected one is accent yellow. They select with a click area a little larger than the tick, and never drag.
- **Marble rows** are flat rows of notes drawn by status, the diamond being Blender's keyframe shape: a hollow diamond Open, a green diamond On Time, a smaller red circle early or late, a larger red square Missed, Blocked or Rolls, drawn above the playhead so the worst reads first. Selected notes are accent yellow, except one that needs attention, which keeps its color with an accent ring. A red ring marks notes closer than 180 ms.
- **Pattern strip:** a slim strip above a marble's notes, nearly invisible while empty; a Group shows as a block there, away from the ruler where the playhead lives. A selected range is a light tint with an edge each side, like Logic's marquee, never a block that could read as a new Pattern.
- **Ruler:** minutes and seconds, a red playhead head and a draggable end bracket, Logic's end marker. Markers sit on it as Logic's named flags: a thin line down the ruler and the name in a quiet chip at its top, accent yellow while selected; only the chip takes a press, so the ruler around it still scrubs. It runs on past the end, shaded like Blender's area past the end frame. The separator under it is Film's render bar, green over rendered frames.
- **Camera row** first: shots as small amber tabs like Final Cut markers, each drawing its span. **Text row** last, in Film: a clip from In to Out for each Text on the screen, like Final Cut's title clips, overlapping clips in two rows; an edge at a note or a Marker keeps it when dragged. Framing problems show as red spans on the Camera row in both workspaces, as the summary counts them in both; a click opens Film.
- A selection made anywhere shows whole along the rows, with the playhead when both fit. Notes drag as in Logic; empty space draws a time marquee.

## Status colors

| State | Color |
| --- | --- |
| Open note | Marble color, hollow in the timeline |
| On Time, within 5 ms | Green |
| Early or Late (5 to 20 ms), Missed, Blocked, Rolls, Can't Reach and every other Problem | Red |
| A tip | Amber, as a triangle |
| Preview out of date | Dimmed with a label |

Colors always come with a shape or label so they read without color.

## Commands

⌘K opens a palette with every command, like Linear, Raycast and Blender's F3 search, grouped by section. A search also finds the other workspace's commands, dimmed with "Opens Track" or "Opens Film", after this one's unless the name starts with the search; a word's start ranks above letters inside a word, as in Linear and Raycast. Choosing one switches first. Commands live in one registry that the palette, context menus, shortcuts and the macOS menu bar share, so a command reads and behaves the same everywhere.

**Menu bar:** MidiMarble, File, Edit, View, Insert, Playback, Track, Window and Help, laid out in `studio/menu-bar.ts`. The app and Window menus and Cut, Copy and Paste are AppKit's own; there is no Settings… while the app has no settings. Items act in the current workspace and are dimmed where they don't apply; states come from the registry. Only ⌘ and ⌃ keys are menu keys; single keys stay with the window, so typing never runs a menu command. Playback and Track items show their single key after a tab in the title ("Next  N"), teaching it without binding it.

## Agents

An agent shows as a collaborator in a shared Figma file: its name, what it is doing, what it just changed. Keep the window free of chat panels, @mentions and agent settings.

- **The Agent button** is a secondary button opening a small menu. Its glyph is yellow while an agent is connected and pulses with the word Working while it works.
- **One place says what's happening:** the notice at the bottom of the canvas, with **Stop**.
- **What an agent changed flashes:** the selection's accent outline fades over 1 s on the wall and its Layers row, as CSS animations so nothing renders per frame. Reduce Motion shows it without the fade.
- **Connect is a click:** no Terminal and no folder in Documents, which also avoids the Documents privacy prompt. MidiMarble only reads the tool's config.

## Film workspace

- **Tiles** follow Paper's Shaders panel: the picture is the tile, square and full-bleed with a small radius, its name under it on one line in 11 px, the full name in the tooltip; no card, no well, no line around the picture. Hover fills the whole tile softly, the current one has the accent ring around its picture, a tile that adds to the grid is an empty dashed picture. One component (`components/Tile.tsx`) and one grid of three columns in every 288 px panel serve Track's and Film's Insert, the skin, wall and theme pickers and Packs, which keeps the same tile size in its wider sheet. A box in a hovered tile's corner names its Pack and opens it in Packs; a quiet second line only for what the tooltip can't say, such as "Can't be read"; Track's tiles end their name in their key. Groups of tiles, as in Packs, take a quiet 11 px title and a hairline between them.
- **Previews** are one set, as Paper shows every shader on the same photo: every skin and Decor item is rendered by one script (`blender/tests/render_previews.py`) with one light rig, one camera rule, its own colors and one opaque backdrop, `--preview-backdrop`, the same image in light and dark. Drawn pictures, such as Track's pieces, a wall's kind or None, sit on the same backdrop. Themes show this film or the theme's still, filling the tile.
- **Pickers** are a row in the inspector that opens one grid of tiles, no headings, the theme's own tile first
- The Film inspector has no prose. Blender's link is one state row with a dot (Changed in Blender with a reset)
- Placing a Text uses a crosshair and a hint with an esc keycap, and returns to Move like Figma's Text tool (⇧-click keeps it)
- **Placing Decor shows its ghost:** while a tile is dragged over the preview, or armed with the pointer over it, the item's shape in the app's look follows the pointer see-through, at its real size through the film camera, where it lands, over Solid and Rendered alike. A Text armed with T shows its letters. Burst, Color Wash and Particles have no place, so no ghost

## Help and hints

- **Quick Help** follows GarageBand's: each region gets an accent outline and a label card in the wall's gutters, covering no controls, and a panel at the bottom right of the wall shows the hovered control's tooltip. There is no second help text per control, only one line per region (`studio/quick-help.ts`).
- **First-run hints** are one calm line in a small popover with a caret toward its anchor (`data-hint-anchor`: a fresh recording's row header, an empty marble row, the Film switch), one at a time, waiting while the anchor is out of view or a menu is open. Like a macOS popover it centers on its anchor and its caret always points at it, covering what's under it, such as Layers' heading under the Film hint, for the moment it shows, but never the tool rail: it wraps to two lines first; no dot.
- **A finished notice belongs to its workspace:** "Flattened Zigzag · Undo" or Build's report goes when the other workspace opens or a sheet such as Export comes up, as a macOS banner doesn't follow to another space. Work in progress and errors stay.
- **Save Changes alert:** "Save changes to Jingle Bells?", "Your changes are lost if you don't save them.", then Don't Save at the left and Cancel and Save… at the right, as in macOS.

## Visual style

- System font (`-apple-system`), compact density like Finder and Logic
- Type scale, as tokens in `styles.css` (`--text-body`, `--text-small`, `--text-micro`, `--text-large`, also Tailwind's `text-*`): 13 px for what is read, body, rows, fields, panel headers (semibold), menus, buttons and sentences such as an empty state's; 11 px for captions, figures, units, section and group titles, tile names and ruler labels; 10 px only inside the timeline's fixed strips (Pattern blocks, Marker chips, title clips, piano keys) and badges. The palette's search field and the LCD time are 15 px and the start window's name 20 px. Numbers use the system font's tabular figures, never a monospaced font
- Radii are three tokens: 4 px for small things (keycaps, swatches, tile pictures, segments), 6 px for controls, rows and tiles, 10 px for every floating surface (menus, popovers, Insert, the floating bar, sheets). Row heights: 24 px for every field, button, menu row and picker row, 28 px for list rows such as Layers, 26 px for every title bar control. Spacing keeps to 2, 4, 8, 12, 16 and 24 px
- Brand yellow from the logo (`#FDE200`) is the accent, used like the highlight yellow in Photos and Final Cut, with dark text on it. **Yellow belongs in exactly two places:**
  1. **The one primary action of a surface:** the bar's accept, a sheet's default button, a popover's first action (Fix)
  2. **The selection:** the active row, selected notes, clips, shots and blocks, a selected range, the focus ring, the armed Insert tile, a dot that links on a drop

  What is merely on or checked is never yellow, like Figma UI3's toolbar and Blender's header: the active tool, Snap, Keep in View, the views, Solo and Repeat take a neutral fill (`--toggle-on`); checkboxes and slider fills a neutral gray (`--check-fill`). A menu's highlighted row is neutral, so it never stands beside the bar's accept as a second yellow. Hints on the wall are never yellow: they take their marble's color. Status colors are not the accent
- The active row is filled with the accent and dark text, like a focused macOS source list; other selected rows are tinted, neutral gray in dark mode, because yellow over dark gray turns olive. A selected Group's rows inside it take the lighter tint, as Figma's children of a selected frame do, though its pieces are selected with it. Selection follows Figma's: a click on the canvas selects a piece's Pattern or Group whole, a double click or ⌘-click reaches the piece, and a child's row in Layers selects exactly that child (ux.md, Layers). A Pattern's Problem is the inspector header's mark, with Fit Again and Flatten in the popover
- The chrome follows the system appearance; every chrome color is a token in `styles.css` with a dark value. The scene keeps one look (Canvas)
- Thin lucide icons at 1.6 to 1.8 stroke in one family; piece icons drawn to match. An icon strokes in one solid color, the gray its see-through color shows on the panel, so its strokes never darken where they cross (`svg.lucide` in `styles.css`)
- Motion is short and functional; Reduce Motion disables decorative animation
- The cursor stays the arrow over buttons, rows and the canvas's pieces and dots, as on the Mac and in Figma, Paper and Blender; never the web's pointing hand. Only a cursor that says what a drag does changes it: the open and closed hand for Hand, Space, turning and dragging, the move cursor on handles, the crosshair while a tool is armed

## Controls

- A time field (In, Out, a Shot's Time) is a text field with a small anchor button at its right end: its menu has Time, Note at Playhead and the Markers, checked for what the time is at, and the button stays lit while the time is at a note or a Marker. The anchor reads on a quiet line under the field, "At Drop + 0.20 s".
- Inspector fields are filled without a border like Figma UI3, label inside on the left and unit on the right. Arrow keys step, Shift ten times. Relation rows (Plays, Moves With, Played By) have a field's shape and a chevron; state rows a colored dot and a short label. Everything in a field's shape hovers alike, as Figma UI3's fields and dropdowns do, whatever it shows inside: the fill stays and a hairline ring appears, on a number, a color, a Select, a relation row and a picker row alike; a picker row keeps the ring while its panel is open. Sections and sub-panels disclose alike, as Figma's sections do: the chevron hangs in the margin before the title, shown while closed or hovered, so the title never moves. The chevron is a title's only hover signal: no fill, and a sub-panel's title keeps its gray. The title's hover and click area reaches into that margin, so the chevron, the gap and the title are one target and the chevron never blinks between them. A closed section keeps its title's weight and color, so it never reads as a sub-panel's quieter row
- **Sliders** as in Paper, where Radius has one and Opacity none: a slider with its field beside it only for a look amount with a natural range, Exposure, Bloom, a light's Strength, Density and Pulse's Amount; every measure, Gravity, a light's Side and Height, positions, sizes and times, is a field that scrubs from its label
- **Help** is one small, quiet ? right after a section's title (`Panel`'s `help`), never among its actions on the right, the small icon button; its bubble hangs under it over everything and stays inside the window. One sentence on what the section is, only where a concept needs it. Its bubble can later hold a still or a short clip
- **A number takes one column** of the two, related ones side by side; it takes the row only when its label would otherwise be cut, as Pattern's Width and Hop Height do. Times with their anchor and text take the row
- **A reset sits inside its field at the right end,** as the file button and a time's anchor do: ↺ while a value is the layer's own, shown while the row is hovered or it has focus, so the field never changes width (`ResetButton`); in a picker row it shows left of the chevron, which keeps the row's edge. A relation row's action, such as Plays' Detach, sits the same way: inside the row left of its arrow, shown while the row is hovered. The value's own color already says it is changed: gray comes from the theme. A section's actions sit at the right of its title, its reset shown; the Key Light resets by section, so its rows carry none
- **Icon buttons come in three sizes,** `data-size` on `.mm-icon-button`: 28 px by default, 24 px `medium` beside a row and in the timeline's and a notice's strips, 20 px `small` inside a field or a section's header, the ? included
- **The inspector header's ⋯** holds what is done to the selection as a whole, as Paper's and Figma's headers do: in Film, Open in Blender (a body's or Pattern's skin, with Make a Copy for a Pack's; Decor, a Made in Blender object or the Camera in the scene), the same as their right-click. It is the one place in the inspector for it: no row or section carries its own Open in Blender
- Title bar controls are all 26 px tall, `--row-titlebar`, and the command palette's highlighted row is neutral like a menu's
- Title bar buttons (Packs, Blender, Agent, Export Film…) share the neutral control style, Packs an icon alone with its tooltip, pressed while its sheet is open, after Figma's secondary buttons. On Blender its logo carries the state: Blender's orange when ready and working, red on error, gray when not installed, never green. The state word is in the tooltip and menu, so the button keeps its width
- A status is the bar's status mark everywhere, its words and actions in its popover. A layer's status sits in the inspector header, as a piece's does: a Decor item or Made in Blender object a marble passes over shows Xcode's amber triangle there, its popover saying so with Move Clear for Decor, never a pill or a line of its own
- Pop-up buttons are native selects; menus are translucent, take keyboard focus and flip to stay inside the window
- Tooltips on window chrome are native `title` tooltips naming the command and shortcut; the tool rail uses Figma-style tooltips with a keycap. The canvas's corner group hangs each tooltip under its own button, one line with a name and its key as macOS and Figma do ("Keep in View F"), the explanation in Help and these docs, and a workspace tab's count explains itself under the tab, below the title bar
- Empty states name the next action: a short Title Case title, one sentence and a button where one fits
