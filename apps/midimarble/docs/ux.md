# MidiMarble UX

MidiMarble is a marble track builder whose tracks play music. A run looks satisfying in short-form video because its visual rhythm follows the musical rhythm. The app owns music and track building. Blender owns the look and the final render.

One project serves two kinds of people:

- A beginner composes a track in the app, styles it through themes and agents and renders without opening Blender
- An advanced user opens the same scene in Blender at any time and changes anything the app does not own

The app is fully offline and targets macOS. Blender is required; an agent is the person's own Claude Code, Codex or Claude app, connected through a local MCP server. There is no account or cloud storage.

Names and strings are in [words.md](words.md), how the window looks and the keys in [design-language.md](design-language.md), how it's built in [architecture.md](architecture.md).

## Making a short

1. **Start:** Import Song… on the start window, or drop a MIDI file on it. A MIDI file's import sheet gives the melody a marble and makes the other notes Backing; a recording comes in as it is, and **Split into Parts** on its right-click menu finds what each instrument plays (Songs and notes). The project opens unsaved on its first note, with the bar under it.
2. **Track:** Return accepts the bar's Next, what Build Entire Track would place there, and moves on. Tab opens the dropdown for the other kinds. Build Entire Track (⇧N) builds every open note at once, each marble from a short start Rail into a Bowl.
3. **Check:** Space plays. The note summary in the timeline header reads "115 built · all on time" when every note plays; otherwise it, the bar's mark or the inspector's mark leads to what's wrong and its Fix (Recovery).
4. **Film:** pick a Theme from the Scene's **Theme** row, change skins under Appearance, then add Decor, Text and shots. Blender renders the look in the background; until a frame is there, Film shows the app's look.
5. **Export:** Export Film… (⌘E). Draft checks motion and timing in about a minute, Final is the film. The sheet's preflight lists problems and tips, and the finished film plays in the sheet with Show in Finder.
6. **Keep it:** ⌘S asks where to save the project; after that it autosaves.

## Window

A window holds one project; there are no document tabs. The title bar shows the project title, Home back to the start window, the Track and Film switch, the panel toggles and the project's actions: in Film the Packs button, then the Blender button (Open in Blender, Restart, Show Log), Agent and Export Film….

**Start window:** New Project, Import Song… and Open Project…, then recent projects and the examples as the same compact rows, each example with a small still and its one-line description; a file dropped anywhere starts a project named after it. The examples are finished projects to play and pull apart, like Logic's demo songs: playgrounds of a few seconds that each teach one thing, then one finished film:

- **First Notes:** the first line of Jingle Bells on one marble, built; a selected note shows what the bar offers there.
- **Zigzag:** twelve fast even notes on one Zigzag; select it to change its Width, or Flatten it.
- **A Rest:** two runs of notes with a rest between, bridged by a Curved Rail.
- **Two Marbles:** "Jingle bells, jingle bells", Melody and Bass each on a marble, in Studio: the example that teaches the look, its tooltip pointing to the Theme row in Film.
- **From a Recording:** a recording and a marble with the 16 notes it suggests, built; tapping T adds notes of your own.
- **Christmas:** the whole Jingle Bells on two marbles, built, dressed with the Christmas Pack and captioned.

The playgrounds wear Pegboard, as a new project does; Two Marbles and Christmas wear Studio. Each opens unsaved in Track, every note on time with no Problems or tips, and its tooltip says what to try. A still of each, from a Draft, stands for it.

Every command is in the macOS menu bar and ⌘K (design-language.md, Commands). Pieces are named per type in time order, marble after marble, and a new piece continues after the highest number in use. The frame is 9:16 by default and can be changed; Track's framing checks use the chosen frame.

**Ways back.** Undo and Redo name the step ("Undo Move Platform"). Revert to Opened… is one more Undo step. The first save after opening keeps the overwritten file as `project.json1`, like Blender's `.blend1`. ⌘C and ⌘V copy pieces and Decor, also into another project; a tied piece pastes free, clear of the run like Duplicate.

**Hiding.** Marbles and the Wall have an eye in Layers. A hidden layer leaves the views for this session only, never the film; a marble's eye hides its pieces too. While one is hidden Film's preview is the app's look. Only Decor's eye is saved and leaves the film.

## Onboarding

The same window serves a beginner and a power user; there is no Beginner mode. Help never blocks the window.

- **New projects and examples open unsaved,** like an untitled macOS document. The host keeps one in `Unsaved Projects` in the app's cache and autosaves there, so a relaunch reopens it; it is never in Recent. Save asks where and moves the package there. Closing one with changes asks "Save changes to Jingle Bells?"; an unchanged one closes silently. Quitting doesn't ask, because it reopens at the next launch.
- **Quick Help** (⇧⌘/) labels the window's regions in place and explains the control under the pointer with its own tooltip. The window stays usable, and it is off at launch.
- **Empty project:** with no song and no notes the wall shows **No Song Yet** with Import Song…, and Add Marble when no marble is left. Notes don't need a Song: T adds one at the playhead while stopped and taps along while playing.
- **First-run hints:** at most three one-line hints, each shown once where the next step is, with no ×; each goes once its step is done. Seen hints are remembered across launches; Reset Hints shows them again. Hints wait while Quick Help, a menu or any notice shows, so after Build Entire Track its report comes first.
  - Beside a fresh recording with no notes on a marble: "Right-click the song to split it into parts", until a song is split or a marble has notes.
  - With a song and no notes: "Press T to add a note at the playhead, or play and tap along with T", until a marble has notes or a song is split. An imported MIDI song needs none, as it opens on its first note with the bar.
  - Once an edit leaves every note on time: "Switch to Film to choose a theme and export", until Film opens.

## Track

Track is the editor: full direct control and a deliberately small set of pieces, on an open canvas like Figma.

### Canvas

- **Everything is an element** to add, select, move, rotate and delete. Add Marble (O) places a release point and a timeline row. Pieces are placed anywhere and act physically at once. Dragging any element recomputes the run live as a what-if.
- **Dots.** Every note has a dot on the run where the marble is at the note's time, carrying its status (design-language.md, Canvas). Badges are only for what has no dot, such as Blocked scenery.
- **A note and its platform are tied, not one thing.** Clicking a dot selects the note, and the bar is on it; clicking a platform selects the platform, with Plays linking to the note. Dragging from a placed dot moves the platform: a drag on the wall never changes the music.
- **Arrows have one meaning each.** ← → move: the bar's ◀ ▶ while it shows, otherwise note to note on the marble in focus or from the playhead. ↑ ↓ always tilt the selected platform or the selected note's platform (⇧ 5°); a quick run of presses is one undo step.
- **⌫ never takes music first.** While the bar shows on something built, ⌫ is its Remove, as a hint first; the note stays. A selected platform goes and its note stays. A selected note goes off its marble with its platform; while the project has a song a pitched note becomes Backing first, so only a second ⌫ deletes it. In the piano roll, and with **Delete Note**, the note goes. A marble goes as Delete Marble says (Songs and notes); the last marble stays.
- **The next step is on screen.** After tapping stops or a song is imported, the wall glides to each marble's next open dot if it is out of view. Framing always keeps clear of the corner group and the bar.
- **A duplicate never changes the run.** ⌘D puts copies on the nearest spot clear of every run and piece, checked with a what-if; failing that beside the run, with a notice; if even that breaks notes nothing is copied. A note has one platform, so a copy never plays it.
- **Two ties, both optional.** A piece that **Moves With** a marble is tied to a moment of its run and moves with upstream edits, playing nothing; the moment is stored against the marble's note before it, so a marble needs a note for it. A platform that **Plays** a note is tied to its dot, the only tie that sounds; clicking a dot with the Platform tool or dropping a platform on a dot makes it. Windmills, rails and tunnels never play notes.
- **Detach** frees a piece where it is; there is no separate pin. A drag keeps what a platform plays (Editing earlier pieces); only Detach, ⌥ or a drop more than 25 cm from its note frees it, with a notice and Undo. A piece tied to nothing offers **Play a Note…** and **Move with a Marble…** in its menu.
- **Rail tool** (B, U for a tunnel), like Figma's pen; points stay editable, and a path drawn from a point on a run follows the marble there. The inspector's Rail | Tunnel switches a path piece in one undo step, keeping its path and tie.
- **The bar is the one way to build a note.** Nothing else on the wall adds a piece except the tools and Insert. A with a platform selected is Fix for it, as a hint first; with nothing selected, for the whole run.
- **Transport lives in the timeline,** like Logic's control bar (design-language.md, Timeline). A typed time or a step to a note glides the marble there into view at the same zoom.
- **Zoom to Fit (⇧1) shows the run, not the film length:** the releases, the pieces and the dots up to each marble's last placed note and the next open dot.
- **Views** (design-language.md, Canvas): 2D to edit, 3D to look around, Camera through the film's camera. Track draws pieces as their hitboxes. Film is where framing is judged, so framing problems open Film with the Camera selected.
- **Keep in View** (F), like Logic's Catch Playhead, is off by default and remembered per project on this device, never in the file. While on, the view glides with the focused marble whenever the playhead moves, never changing the zoom; panning or zooming by hand turns it off. Off, playing and dragging the playhead never move the wall.
- **Snap** (⇧⇥), on by default in 2D, pulls a dragged piece to notes and marbles; holding ⌥ while dragging skips it.
- **Gravity** is a project setting in Track's Scene (0.05 to 2, default 0.25). Lower gravity gives smaller hops and denser columns with every note on time: about 10 bars in frame on `reference-20` against 6 at 0.5. Very fast rhythms need care at the default (references.md, Measured limits). Gravity is never changed for you, since it sets the film's pace.

### Songs and notes

A note belongs to exactly one place: a marble, which strikes it, or **Backing**, heard in the film with no piece. A split recording's parts suggest notes too, which stay the parts' and are never Backing (Parts). A project has any number of songs, MIDI and recordings alike, or none, and a marble needs none.

- **Rows** (design-language.md, Timeline): one per song on top, then a flat row per marble. A MIDI song expands into a piano roll, the one place notes are edited by pitch; a recording stays a waveform with its notes as ticks, and once split expands into a lane per part. A marble's note lasts up to 0.6 s, a Backing note up to 4 s.
- **Handing notes over.** 1 to 9 hand the selected notes to that marble and 0 to **None**, keeping their IDs, in one undo step, the same as **Played By** on a note's right-click menu and the inspector's **Marble** field. None makes a song's notes Backing ("12 notes are Backing now"). A platform goes with its note: to the other marble's run, or removed for Backing, and a notice says which. A following piece re-ties to the marble's nearest note, else it stands free.
- **Delete Marble** takes the marble, its pieces and its notes in one undo step, except a MIDI song's notes: they become that song's Backing again, keeping their IDs: "Deleted Marble 2. Its 51 notes are Backing now." A recording's notes, its beats and notes tied to no song go with the marble, which leaves the part notes it played free. ⌫ on one or several marbles, the menu and an agent's `removeMarble` all follow this rule; the last marble stays.
- **MIDI import** keeps every note. The sheet gives one marble to the melody (the melodic track whose notes sit highest) and makes the rest Backing; checking another instrument gives it a marble. A marble plays one note at a time at least 180 ms apart, so chords spread over marbles or keep their top note; drum tracks are left out. An agent's `file.importMidi` takes the same defaults, and `parts` checks the instruments it names.
- **Recordings** already hold the music; their notes only mark strikes. **Add 193 Suggested Notes** places notes on detected onsets. Tapping (T) records notes while the song plays and places one at the playhead while stopped; a tapped note never comes too soon to reach. A video counts as a recording: its sound is the song.
- **Adding songs.** Import Song… (⌘I), Song… under + or a dropped file. The first song releases its marble at 0 and a MIDI file's first note at 0:00.50; the next lands at the playhead. A MIDI file opens its import sheet; a recording or video comes in as it is. **Delete Song** removes the file and its Backing in one undo step, asking first only when Backing notes would be lost; marbles keep their notes.
- **Tied notes.** A note tied to a song moves with it; untied it is the marble's own. Imported, tapped and suggested notes are tied. The marble's **Song** field, under Timing › Song Tie, ties or detaches all its notes; detaching moves nothing.
- **Moving a song** (its clip, or **Starts At**, where the song is first heard past a trimmed start) moves it, its Backing and its tied notes on a 25 ms grid in one undo step. A marble that plays only this song moves its whole run with it, released before 0 if need be, already falling as the film opens; a song stops only where a note it plays would come before 0. A marble with notes of its own keeps its release, and Problems show where it no longer fits. A recording may start before 0; what falls before 0 is cut like a trimmed clip.
- **What sounds.** A marble's notes play through its **Sound**; Backing on its own channel in the song's first MIDI program when the bank has it, else piano. A note without a pitch plays nothing, and nor does a recording's note: the recording plays it. The same sounds render the film's soundtrack.
- **Mute and Solo** on a marble's, song's or part's row are session view state, never saved and without Undo. What is muted is left out of the film's soundtrack, which the export sheet says, except a part, as a recording always plays whole in the film; solo never shapes the film.
- **Timing is shown, not heard.** During playback a note's mark flashes in its status color, on its row and where it lands on the wall.
- **A missing recording is a Problem** ("take.wav is missing"); it plays again once the file is back, with no restart. A project without a Song works fully; Export Film… warns without blocking.

**Trimming a song,** like Final Cut's clips and Logic's regions: dragging the start or end of a song's clip trims it, the file untouched. A chip says the edge's time in the file and how many of the marbles' notes it leaves outside ("0:12.40 · 3 notes outside the song"); the drag lands on the 25 ms grid in one undo step, **Trim Song**, and Esc puts it back. A trim stays inside the file and at least 0.5 s long; dragging an end back out brings back what it hid. The Song's inspector has **Trim Start** and **Trim End** in the file's seconds, and a reset. Agents use `trimSong`.

- **A start trim ripples,** as Final Cut's magnetic timeline does: the song moves earlier by what it cut, as Moving a song moves it, so what it plays begins where the song began and every run stays on time. An end trim moves nothing; the song stops earlier.
- **Parts trim with their song,** like a clip's linked audio: their waveforms and notes show only inside the trim, and a note outside can't be selected or handed over.
- **Outside the trim** Backing is hidden and silent, in playback and the film; a Backing note held past the end stops there. A marble's notes tied to the song stay on the marble and in its run, so nothing breaks, but play no sound and count for nothing in Fit to Song. They carry the tip **Outside the Song** ("3 of Melody's notes are outside the song"), whose popover offers **Remove Notes Outside the Song**: those notes go with their platforms in one undo step, and a marble with no track then releases 0.5 s before its first note left.

**Split into Parts** finds what each instrument of a recording plays, like Logic's Stem Splitter: **Vocals**, **Drums**, **Bass**, **Guitar**, **Piano** and **Other**. It is on the song's right-click menu, its timeline row, Layers, the File menu and ⌘K. One song splits at a time, about 15 s a minute of song, while the window stays usable and Film's background render holds. The notice says how far it is with **Stop**, which leaves the song as it was: "Downloading the splitter · 60 MB" the first time on a Mac, then "Splitting into parts · 42% · about 20 s left". When done the song gains its parts in one undo step and the notice says "Split into 4 parts · 0:48" with Undo; an error offers **Try Again**. A sung melody comes out about 70 to 80 % right, an instrument about 90 to 95 %.

**Parts** are lanes under their song, one per part the recording has. Each lane shows the part's waveform with the notes it suggests on top as ticks, by pitch like a small piano roll, the drums as hits, with "54 notes" or "128 beats" in its header and "20 on marbles" once marbles play some. A part's notes are read-only suggestions kept on the part, never Backing: nothing drags, adds or deletes them, and they never sound on their own, as the recording plays them. Parts are kept in the project, so reopening never splits again.

- **One marble at most plays a part's note,** as a MIDI note has one place: through a note of its own tied to the song within 20 ms and of the same pitch, or a beat without one for the drums. Its tick is faint while free and takes that marble's color once played; should two marbles match, the first in track order has it.
- **Selecting** works as on a marble's row, one lane at a time: click, ⇧-click, a time marquee on empty space, Esc clears. Selected notes are accent yellow. With **Show Part Notes** off (timeline ⋯ and View menu, remembered on this Mac) the ticks aren't drawn, so nothing is selected.
- **Handing them over** is as for MIDI notes: 1 to 9 or **Played By** give the selected notes to that marble in one undo step. A note another marble plays moves from it, with its platform; a free one gets a new note tied to the recording; one closer than 180 ms to the marble's notes stays where it was, the top one of notes struck together going first. **New Marble** does it for a new marble named after the part, "Bass", then "Bass 2". 0, or **None**, takes the notes off their marble, platform and all, and frees them. The notice says it with Undo: "Bass plays 12 notes · 4 moved from Marble 1 · 3 skipped, too close to its notes".
- **The note's menu** is a MIDI note's without Delete Note, Rebuild From Here or platform: Go to Note, Play from Note, then Played By with each marble, New Marble and None. The lane's own menu holds **Give Part a Marble**, which hands all the part's notes to a new marble named after it as New Marble does, and **Remove Parts**.
- **The inspector** is the note inspector, read-only but for Played By: Pitch, Time and Length as readouts, then **Marble** (each marble, or None), **Part** and the marble's note as a link.
- **Mute and Solo on a part** are for listening: the recording plays whole until a part is soloed or muted, then as the parts heard. The song's own Mute and Solo win over its parts'.
- **Remove Parts** (song's menu, File menu, ⌘K) takes the parts away in one undo step; marbles keep the notes they were given, as the recording's beats: "Removed 4 parts. Marbles keep their 54 notes."

### Markers

A **Marker** names a moment of the film, such as the Drop or the Chorus, as in Blender, Final Cut and Logic. **M** adds one at the playhead (in Track the bar's Flip keeps M while it offers one), and so do **Add Marker** in the timeline's ⋯ menu and ⌘K. It shows on the ruler as a flag, "Marker 3" until renamed: a drag moves it, a double-click renames it, Delete removes it, each one Undo step. Added where a song is heard, it moves with that song, through a drag of the clip or a start trim; elsewhere it stays at its time. Markers never change a run. Timing (Film) and reactions use them; in Blender each is a timeline marker of the same name.

### Length and ending

The person decides where the film ends, like a video timeline's end. The length is the transport's second time and the ruler's end marker.

- **It changes only when typed, dragged or set by Fit to Song,** between 0.5 s and an hour. Edits of notes and pieces never move it. **Fit to Song** is offered when the song ends more than 1 s before the length or runs past it; it reads the notes the marbles play (Backing without them), never a recording's file length, and its notice says where the film now ends.
- **What sets it for you:** the first song into a project without notes, a MIDI file to its notes and a recording to its end. Two things stretch it because nothing could work otherwise, and say so: a Bowl placed by Build Entire Track or Add Bowl when the film would end before the catch, and taps past the end. While tapping, playback runs on to at least 0:12.
- **The tail** (`filmTail` in `music/marble-commands.ts`): when every marble that plays last has a Bowl that catches it, the film ends 0.1 s after the last of them leaves the frame, 0.6 to 1.5 s after the last note; a Bowl that misses keeps 1.2 s (`BOWL_TAIL`); otherwise 0.4 s (`SONG_TAIL`). It is measured by a what-if, so nothing new is stored. The camera holds on the last note, so the film ends on the marble, and the soundtrack fades over the last 0.4 s.

### Layers

The sidebar's Layers holds everything in the scene, like Blender's Outliner; settings that aren't things, such as Gravity and Format, stay in the Scene. The timeline holds only what changes over time, like a dope sheet: shots, songs, marbles with their notes, and in Film Text on the screen.

Both workspaces list in one order (words.md, Layers): Scene, Camera, Wall, songs, each marble with the pieces it plays or follows in note order, **Track Pieces** (those no marble plays or follows, which marbles can still hit), then in Film Lights and Decor. Selecting a layer anywhere selects it everywhere, and an empty selection is the Scene: a click on empty space or Esc selects it. Each layer owns its settings in the inspector (design-language.md, Inspector).

**Selecting inside a Group** follows Figma's rule, the same in Track and Film. On the canvas a click on a piece, or on an item of an Array, Scatter or Decor Group, selects its Pattern or Group whole; a double click or ⌘-click reaches the single piece or item, a live Pattern's included. Once inside, a click on a sibling selects that sibling, and a click outside takes the next Group whole again; Escape steps out one level, from a piece to its Pattern or Group, then to nothing. The hover outline on Track's wall shows what a click would select: the whole Pattern or Group, or one piece once inside it or with ⌘ held. In Layers a click on a child row selects exactly that child; Shift and ⌘ add and toggle as on any row.

**Insert** (+ in the tool rail, ⇧I) holds what you place on the wall: the track in Track, Decor and Text in Film. A tile dragged over the wall shows its ghost where it lands, a piece or a marble in Track, Decor's shape in Film, and Escape cancels the drag; a click arms it for the next click on the wall. The + beside each Layers heading and the timeline's + open one Add menu, like Blender's ⇧A, with what that place holds; the timeline's lists only what has a row there (Song…, Marble, Shot). In Film it holds **Array ▸ Line, Zigzag** and **Scatter**.

### Wall

The track lives on a wall. Pieces move in the wall plane, rotate only around its normal and keep a fixed distance from it; marbles are locked to the plane, which keeps runs predictable. In Track it is always the plain Pegboard, whatever its skin in Film; its peg holes are a ruler at real scale and nothing snaps to them. Rotation follows Figma and turns around the point the marble lands; brackets adjust to reach the wall.

### Pieces

| Piece | Kind | Purpose |
| --- | --- | --- |
| Platform | Music | The surface the marble strikes; tied to a dot it plays that note |
| Rail | Scenery | Visible path for rests and rolling |
| Tunnel | Scenery | A tube that hides the marble; length and slope set the travel time |
| Windmill | Scenery | A moving piece the marble strikes; spins with damping or a motor |
| Bowl | Scenery | Collects the marble and holds it, so the film ends on the catch |

Only platforms are music. Striking a windmill or rolling a rail is a contact, never a note or a miss. Scenery is free or follows a moment of a run; the windmill tool places one on the run, not on a dot, and the assists never put scenery on a note. Free and following pieces are environment any marble may strike; only another marble's music pieces, and other marbles, count as stray contacts.

Each type is one definition with a physics shape and a few physical parameters. New projects use a kit 1.5 times the Marble Race Kit: 24 mm marbles and platforms 3 cm long and 13 cm deep, spaced as 9 cm bars (references.md). Depth is visual; the marble runs at half the bars' Depth.

**Rail.** One path or several, like one Blender curve with several splines: one row, one hitbox, one skin. **Layout** generates the paths: **Drawn**, **Curve**, **C**, **Chain** (curved turns one under another) and **Switchback** (straight legs one under another, each one bent wire so the marble rolls through the turn). After a rail the marble flies free and the next platform goes where it is at that note's time.

**Bowl.** The marble drops in and stays, like the catcher in the reference short. An ordinary piece, added by hand, by an agent or by Build Entire Track. A marble has at most one, and it goes with the marble's last note, as a platform goes with its note. **Add Bowl** keeps the first spot below the last note where a what-if shows the marble landing and staying, no note breaking and nothing touching another marble or its pieces. **Place Bowl Again** sits under a bad pill.

**Release.** Each marble has its own release position and time, independent of its first note; an import releases it 0.5 s before its first note, so the film doesn't open on a long empty fall. The time is a ring on the marble's row and **Release** in its inspector, the spot its **Position** (X, Y). Moving it, pieces that play or follow a note slide with it and stay on time; free pieces stay. A release past the first note is kept as asked: those notes read Can't Reach or Missed, with Undo and Fix.

**Start rail.** Build Entire Track starts each bare marble on a short Rail, at least 10° and 6 cm, so it rolls into its first note instead of falling. It is ordinary and can be deleted.

### Patterns

A Pattern is a shape built over a stretch of a marble's notes or a rest, chosen in the bar's dropdown: **Zigzag** and **Staircase** over notes, **Curved Rail** and **Switchback** on a rest. Track only; one marble at a time. Build Entire Track places them too, as live Patterns.

- **Selecting a stretch:** drag over notes in the marble's row, or a range in its Pattern strip, a slim strip above its notes, also over silence. On one note the stretch is its phrase: up to eight notes, until a gap over 1.2 s.
- **Checked before anything changes.** Opening the dropdown asks each kind in turn and greys out what doesn't fit with its reason; a row under the pointer shows its ghost. Accepting makes a Group in one Undo step. A Group's settings and agents go through the same check, with progress and Stop in the notice (⌘Z while fitting is Stop); what doesn't fit changes nothing and offers what does ("Use Notes 12–15", "Use Width 12 cm").
- **A live Pattern** is a closed row in Layers and a block in the strip; its edges resize it, which fits it again. Its inspector has **Width**, **Hop Height** and, under Limits, **Tilt Limit**, like Blender's Adjust Last Operation. Clicking one of its pieces selects the Pattern; a double click, ⌘-click or its Layers row reaches the piece, like a Figma instance's child. A piece reached that way keeps its place and shape the Pattern's, like Blender's Array modifier: its inspector shows what it plays, reads "Part of Zigzag" and greys its Position, Shape and Physics, and a press on one of them, a tilt or Delete says "Part of Zigzag." with **Flatten**. In Film it takes its own Skin and Appearance, Decor that Moves With it and Light Up. Depth stays free. Delete with the Pattern selected takes its pieces.
- **A live Pattern moves whole,** by dragging one of its pieces on the wall or its block along the row. The hint shows every piece of the Pattern, in the marble's color where it plays and red where it doesn't, and a chip by the pointer says "Checking…", "Plays" or "Breaks 3 notes" with one short line why, and where pieces off screen are ("1 more above"). A drop lands in one Undo step when it fits and otherwise changes nothing; Esc cancels.
- **Flatten** (⌥⌘B), like Blender's Apply, keeps the pieces and removes the Pattern in one Undo step: they stay a plain Group and nothing fits them again. Nothing flattens by itself.
- **On a built song** a Pattern keeps the track's height and ends where the next note waits, so what follows stays where it can; the check says when it can't. A silence of 0.55 s or more inside a Zigzag or Staircase gets a Curved Rail fitted with the bars around it, as the reference bridges its section changes.
- **Notes before a Pattern don't have to be built:** the marble is released just above the range and the notes before stay Open. A fall of a meter or more past unbuilt notes is out of order, and the check says which notes to build first.
- **Asked values are kept.** Without a Width the app picks one that fits; a Width set by a person or agent is never changed, and a nearby one that fits is offered. The Tilt Limit is 40° unless asked otherwise. Nothing falls back silently.
- **Changing Gravity** fits every live Pattern again in one Undo step. When it would stop a note playing or add a Problem nothing changes, and the notice says so with **Change Anyway**. Changing a Group fits that marble's later Groups again when the marble now leaves it differently.

A **plain Group** has no Pattern: ⌘G makes one of the selected pieces and ⇧⌘G takes it apart, like Figma. A click selects the whole Group and a drag moves it; ⌘-click, a double click or its Layers row reaches one piece, which then edits and moves on its own. A live Pattern's pieces can't be grouped.

### The bar

A track is built note by note in the floating bar at the bottom of the wall. It shows for a selected note, several notes, a rest or a piece tied to one; a new track opens on its first note. It hides while playing, dragging, drawing and building. Its look is in design-language.md, The floating bar.

- **Where** (◀ 12 / 51 ▶, ← →) only moves, and stops on a long rest; a rest holding a piece selects it. **What** is the choice: on an open note or rest, **Next**; on something built, the piece's type.
- **Next is Build Entire Track's next step,** through the same code with the marble's own Build settings (Tolerance, Look Ahead, Variety): what fills a rest in the build's order, a Zigzag or Staircase where a stretch starts, otherwise a Platform. It reads **Checking…** with a spinner until the build has chosen, then names it (Add Platform, Add Zigzag · 6 notes, Add Curved Rail), never a guess that changes. It never touches what's behind. Where the build would turn or rebuild earlier pieces, Next places nothing; the popover says so, names the piece that sends the marble here and offers **Go to Platform 15**, where **Fix** and **Rebuild From Here** are.
- **No Adjust:** the bar builds the track. Tilt is in the inspector, on the canvas and ↑ ↓. **Flip** (M) applies only at the end of what's built and shows as a hint.
- **The status mark's popover** says what's wrong and why, from its cause ("Platform 1 sends Melody past Platform 2"), and what to do: **Fix**, **Go to Platform 1**, or a reachability fix. Going to a problem from the timeline opens it at once.
- **The hint.** The wall shows the current choice from `propose`: a chosen Platform's shape at once, then where the marble goes. Next shows nothing until the build's choice is there. Next can take a second or more where the build tries a Pattern or a rest's kinds, so the dropdown never waits for it. Nothing changes until it's accepted, and accepting applies exactly what it showed.
- **Enter accepts and moves on** in one Undo step; a press before the answer waits for it. It moves on to the next open note after what landed: past all the notes of a Zigzag, to the note a rest's rail leaves open, to the stop after a changed piece. N is the same, and with nothing selected opens the bar where building goes on. Undo of what the bar landed goes back to where it stood. Esc takes back a choice, then the selection.
- **The dropdown** (▾ or Tab) offers the other kinds, each with whether it fits: on an open note Platform, Zigzag and Staircase; on a rest Curved Rail, Switchback, then Platform; on something built Change to each, Rebuild From Here and Remove; Build Entire Track last while notes are open. It opens at once while Next reads Checking…, and choosing a row stops Next's search; Esc brings Next back. Changing a built note says first what happens to later notes ("2 later pieces change to keep notes on time."), and one that breaks notes reads Remove Anyway, never a plain accept.
- **An empty rest** gets what Build Entire Track puts there (Recovery, Rests). A Curved Rail is one stroke where one holds the marble, up to 1.55 s of silence. When nothing fits, Enter opens the dropdown and ▶ goes on.
- **Past the built notes** the bar offers only **Build Up to Here**, which builds up to that note as Build Entire Track does in one Undo step and goes on to the next open note. The guide line runs on to a dashed dot where the note would be, with a chip: "Note 31 · build up to here".
- **Messages never grow the bar.** What's about the note lands in its popover; accepting something with a Problem ("Add Zigzag Anyway") turns the mark red and pulses it once. Everything else is a notice above the bar.
- **The view keeps the work readable:** the note, its piece and the hint stay whole above the bar at a zoom where a platform reads, then as much of the track around as fits (design-language.md, The floating bar).
- **The guide line** shows each marble's line as a quiet dashed line in its color, straight down from its release unless an agent set points. Nothing edits it in the window.

Three verbs build: **Next** (one step, never touching what's behind), **Build Entire Track**, **Build Up to Here** and **Rebuild From Here** (the build over a stretch), and **Fix** (mends what's broken, keeping the layout). Agents ask the same through `build.propose` without a kind for Next, `build.accept`, `build.track`, `build.rebuildFrom` and `build.fix`. Assists run in their own workers, so the live run never waits, and each kind keeps only its newest question.

### Build Entire Track

In the bar's dropdown, ⌘K, the Track menu and ⇧N; `build.track` for an agent. It works like a patient person. Marbles are built together in time order, so each keeps clear of the others. Each step takes the first option that keeps every placed note on time, every marble on its own pieces and the next dot in its band near the shared pace: a rail for a rest; where a stretch starts a Zigzag over up to 8 notes, then a Staircase, each only when it keeps the marble near its line; then plain placements and a wider search. When none does it turns earlier platforms or backs up; only when that keeps failing, and only in a song's first 40 s, does it start over with the releases moved a few millimeters; further in it leaves that note for Fix. A marble's **Build** settings steer it and Next alike.

**While it builds** the wall follows the newest pieces with the last few built above them, like Logic's Catch Playhead while recording: it glides on only when the newest leaves the frame, at a zoom where a platform is 25 to 28 px, never cutting an earlier piece at the top edge. Pieces appear as found, and the notice reads "Building track · 42 of 115 notes · about 40 s left" with Stop. The run still to come is the marble's track a step quieter. A pan or zoom by hand stops the following until the next build. Reduce Motion jumps instead of gliding.

**When it ends** the playhead is at 0:00 and the wall shows the start of the track, clear of the report, as a project opens; ⇧1 shows the whole track. The report is one line, "Built the track: 51 of 51 notes on time, 43 pieces.", with the rest behind Details: notes that need attention, turned platforms, a longer film. Build Up to Here follows and ends the same way.

- **One undo step,** finished or stopped. Stop or any other edit ends it; what it built stays.
- **Your pieces stay.** A placed piece is turned only when nothing else solves a note, and the notice says so. Pieces are never removed.
- **It finishes.** A note nothing solves gets the flattest tilt that plays it, or stays open, and the notice names those notes with Fix.
- **It refuses at once what can't fit.** Before placing anything it checks that the frame holds every marble's release for the whole film. Releases further apart than that, or one outside the frame, place nothing, and the notice names the marbles and the fix: "Melody and Bass are released 80 cm apart, and the frame holds marbles at most 56 cm apart, so the first notes of Melody and Bass would lie outside the frame. Move a release nearer the other, to within 56 cm." A release too near the frame's edge builds anyway, and the report says it may stall there.
- **It never hangs.** A build that places no new note for 30 s stops there, keeps what it built and names the note and the cause: "Stopped building at Note 1 of Melody (0:01.30): no new note for 30 s. Melody is released 1.3 s before its first note, a fall too long to aim at it. Release it about 0.5 s before the note."
- **The same project gets the same track.**

### Recovery

An edit that breaks the run offers its fix where the person is looking, like Xcode's Fix-its, so ⌘Z is never the only way out.

- **Every notice that reports an edit has Undo** while that edit is the latest. A notice with actions stays 10 s, and while the pointer is over it.
- **One Fix.** Undo goes back; Fix mends what's there; Rebuild From Here builds again. When an edit breaks notes, the bar's mark and the summary's pulse once with no notice, since the what-if said it before. A problem is said once in each place, the popovers of the inspector's mark and the bar's mark, each with Fix. Fix always reads Fix and says afterward what it did or why it couldn't.
- **Fix for the whole run** mends one problem at a time from the earliest, placing the platforms before it again and stepping back when that fails. A try is kept only when the problem moved later, no other marble lost a note and no new problem appeared. Blocked scenery gets a new bridge or moves clear; deleting is the person's call. Fix works on a copy and lands as one undo step only when the run ends with fewer problems; otherwise nothing changes and the notice says so.
- **Fix for one piece:** a platform off time is placed again; for a platform another marble hits, that marble's platform before it is tilted; scenery gets a new bridge or the shortest nudge off the runs; a Bowl is placed again. A change to another piece is refused when it breaks a note.
- **Problems are physics** (`track-problems.ts`, shared by Build Entire Track, the bar, Fix and the Problems list): two pieces closer than 1.2 cm in the wall plane, using the real skin size; a second strike on a platform; a roll, as the marble must rise half a marble radius along a platform's normal within 0.1 s of its note; a marble passing through a skin. Rests after a marble's last note, on a rail or in a Bowl don't count. Fix puts playing first, so it can leave one of these.
- **Back on Rail** is a tip, outside the Problems count: a bounce off a note's platform back onto the rail just left, where the marble lands and rolls on it, reads "Melody bounces back onto Rail 4" on both pieces, since Build Entire Track doesn't avoid it yet. A graze of the rail's end isn't one.
- **Marbles may cross.** A marble stays in its band where it can; when no tilt fits there it may cross another's path, touching neither that marble nor its pieces and staying in frame.
- **Rebuild From Here** keeps everything up to a note on every marble, never turning a kept piece or moving a release, and builds the rest with Build Entire Track's logic in one undo step. A person turns one platform and the track follows. `build.track {from: hitId}` is the same.
- **Rests** follow one order in Build Entire Track and Next: a single Curved Rail where one holds the marble, then a straight Rail, then the Switchback layout, then a Platform at the next note. `build.track {gapPiece}` asks one first; **Chain** is opt-in. How long a silence must be to count as a rest is in architecture.md, Builder.
- **Pieces another marble hits** show "Bass hits Rail 6 of Melody" in the list, a badge on the row and a **Hit by Bass** status mark with Fix in its popover.
- **Open notes that can't get a platform** read **Can't Reach** (words.md, Timing statuses), the popover saying why, with Move Release Earlier or Later and Make Backing where they help.

### Editing earlier pieces

**An edit does what you asked and nothing else,** like Figma or Blender. Moving or tilting a piece changes that piece and what immediately depends on it; the rest of the track stays where it is, on time. Drag, ↑ ↓, inspector values, Lands At, ⌫, Make Backing and an agent's `project.execute` all behave the same, in one undo step.

- **The next platform takes up a change.** It gets the tilt and bounce that send the marble on as before; later notes keep their run and move together, and a notice says how far. When that would leave the frame or run into something, the next two platforms take it up and nothing later moves. Nothing is said when nothing went wrong.
- **A drag keeps what a platform plays, and a drop sticks.** Within its note's reach a platform slides along its bar, changing nothing. Further, it lands where dropped and keeps Plays: the platform before it sends the marble there and the next ones take up the rest, even if that breaks later notes, which the chip says. A platform right after a Rail stays on its line. A spot that truly can't be played says why ("Platform 4 stays where it is: the marble leaves Rail 2 here."), and one out of reach goes as far as it can.
- **A break stays one problem.** When nothing takes it up, the first note the marble no longer reaches is Missed with its flight line, and every later piece of that marble waits where it was, reading **Waiting**. The notice leads with Undo and Fix. A typed or scrubbed Tilt or Move says it first and changes nothing, with **Tilt Anyway**. A live Pattern's pieces can't take up a change.
- **Fix brings the marble back:** it tilts the platforms before the break to reach the waiting pieces, else tries the whole-run Fix on a copy for up to 10 s and lands it only if every note plays.

A free piece keeps its position when the run moves. The run after the playhead is drawn quieter, so the person builds up to the playhead and goes on from there.

### Several marbles

All marbles share one physics world, simulated ahead of the playhead. Marbles can collide with each other and any piece, and editing one marble's track can change another's timing; Track reports new or removed marble contacts after each edit.

One camera frames every marble, so they stay together:

- **Bands side by side.** Each marble gets a band 0.26 m wide, about three bar lengths, side by side in release order; the import places new marbles that far apart, and each marble's assists keep it in its band.
- **Shared descent pace.** A target height that falls at a constant rate, from the default bounce at the median interval between notes, fast enough that a zigzag's bounce clears the bar it passes under (architecture.md, Frame bands and descent pace). The assists keep every marble's dots within 0.25 m of it, and the film camera follows it.

A note sounds only when the marble strikes its piece. A first contact slower than 0.3 m/s along the normal (scaled with Gravity), such as resting or rolling onto a piece, Rolls.

### Long falls

A free fall of more than 33 cm between two notes with no rail is a tip at the note it falls from: "Marble 1 falls 69 cm at 0:16: a Curved Rail fills that gap". 33 cm is half the default frame on the wall; the reference falls 4 to 5 cm between notes and bridges its rests with a wire. It isn't a Problem, since every note plays. A Pattern refuses a fall of a meter or more.

## Physics and handoff

The app owns physics. Rapier and Blender's Bullet don't give identical results, and small differences grow along a chain of bounces until the marble misses its notes, so one engine records the motion and Blender plays it back. The app writes the scene straight into the `.blend` through the running Blender worker (architecture.md, Blender bridge). Every body has **Triggers**, its timing as values Blender reads (`Hit · since` and the rest), and every Marker is a timeline marker, so reactions can hook up to hits and Markers; reactions never change the physics, and presses stay small so a resting marble doesn't seem to float.

## Film

Film is art direction: the person chooses, describes and toggles, and Blender is the editor for fine work. Track defines the bodies; Film gives them their look: the Theme, Skins, Decor, Text, Image, lights and the camera. It has no transform handles, since each change needs a Blender render and dragging would feel slow and duplicate Blender. Entering Film selects the Scene when Track left a piece or note selected, so the theme is in view.

Clicking the preview selects through an object ID pass, or in the app's look, by Track's rule: a piece or grouped item selects its Pattern or Group whole, and a double click or ⌘-click reaches it (Layers, Selecting inside a Group). A piece selected outside the frame moves the playhead to when it plays. In Blender the Outliner reads like Layers: a **MidiMarble** collection with a collection per layer, in Layers' words (words.md).

**Open in Blender** (the Blender button, ⌘K) opens the scene in a Blender window; from the inspector header's ⋯ in Film, or a body's or Decor's right-click menu, it opens one thing: every body, Pattern, Decor item, Made in Blender object and the Camera has the ⋯, the Scene, the wall, lights and the song none. A Decor item opens the scene with it selected and framed; a body opens its skin. A skin of the project's own opens as its own file, as Blender's Asset Browser opens an asset's file; saving there and coming back to MidiMarble syncs, so every body wearing it follows. The track's shape and timing stay MidiMarble's either way.

**Make a Copy.** A Pack's skin never changes, so Open in Blender on one first offers **Make a Copy**, as Final Cut's "Open a copy in Motion" does: "Gold Plate Copy" under **This Project** with the same settings, worn by the selection, and Pack updates no longer reach it. It is also in the Skin row's ⋯, a body's right-click and ⌘K. A copy holds platforms, blocks, Bowls and marbles; a Rail's, Tunnel's or Windmill's skin bends along its piece and can't be copied.

### Themes and skins

A **Theme** is the whole look: a skin and property defaults per kind of body, the wall, the lights, the room and Image, stored in the project. There is no edit-theme concept: changes are made on the layer itself, each with its reset, while a value not changed reads gray with "From Studio" in its tooltip, and picking any theme restyles everything except those changes. The Scene's **Theme** row counts them, **Studio · 3 changes**, with Reset as one undo step. Added lights and Decor are added things, not changes. A theme never adds or removes anything and brings no Decor. A new theme is a request to the agent, which makes it with `add_asset` and `updateFilm` and exports it as a Pack.

**The Theme picker** opens from the Scene's Theme row, as Keynote's Change Theme sits in its Document inspector, and is the skin picker's: every theme as a tile of this film at the playhead in that theme, Starter's first. While it's open Blender renders the stills one by one and keeps each until the film or the time changes; until then a tile shows the theme's own picture. Hovering a tile shows its still over Film's preview, as Final Cut's viewer shows a skimmed effect; a click wears it as one Undo step and closes the picker; the worn one is ringed.

**Packs**, from the title bar's button beside Blender (Film only) and ⌘K **Packs…**, like Figma's Libraries and Ableton's Packs, shows what this Mac has, calm like Blender's Asset Browser: the Packs on the left by name, Starter first, with a quiet **New Pack…** under them, and on the right the chosen one's one-line description (the list names it), its **Themes** (the worn one ringed), **Skins**, **Decor** and **Text** as tiles the size of a picker's, a theme's showing its own picture, and on a Pack of your own its **Notes for Agents** (its AGENTS.md) folded at the bottom. It shows and manages, never wears or places: a theme is worn from the Theme row, a skin from a body's Skin, Decor from Insert, so each action keeps one place. Its foot holds **Import Pack…** and **Done**; an imported Pack, or one made here, has **Remove**.

**New Pack…** asks for a name in place (Return makes it, Esc leaves it) and makes a Pack of your own on this Mac, listed with the imported ones and filled from the open film: its look as a theme of that name, the film's own skins and Decor it wears or places (made by an agent, imported, or made with Make a Copy; a Pack's copies stay that Pack's), and Notes for Agents started from what the film wears. Only a Pack made here changes; the built-in and imported ones are read-only. On one of your own every section shows, empty or not: **＋ This Film's Look** ends the Themes row and adds the look as another theme, named in place (the project title to start); **＋ This Film's Skins** and **＋ This Film's Decor** ending Skins and Decor list this film's own items the Pack doesn't hold yet, and choosing one copies it in. A tile's ⋯ on hover, or its right-click, has **Remove from Pack**, and a theme's **Rename**; a skin a theme of the Pack wears stays until that theme goes. Its Notes for Agents are a text field, saved when you leave it. **Show in Finder** shows its folder, which is how a Pack is shared; Remove asks first, since nothing else has a copy.

**The Scene** in Film holds the Theme row and Format, the two choices made once, then **Image**, folded until opened: **Background** (the room around the wall, never seen but tinting the fill light and reflections, Blender's World color), **Exposure**, the whole frame's brightness in stops on top of the theme's, as Blender's Color Management has it, and **Bloom**, how much what glows spills light, Blender's compositor glare. Each is the theme's until set, with a reset, and counts as a change on the Theme row.

**A Skin** is what a body wears: a marble, a piece or the Wall. What a body wears is the film's, never the track's: its own skin, else its Group's, else the theme's. Selecting bodies shows **Appearance**, whose Skin row reads **Gold Plate · From Studio** for the theme's skin, or a skin of its own by name with a reset; it is the only row that says From Studio. A selected Pattern or Group shows its own Skin row, like a Figma instance's properties: its pieces of that kind wear it, the ones a refit makes later too, and a piece given its own keeps it. ⌥-click on a tile, or its right-click **Apply to All Platforms**, applies to all of a type. **A skin never changes a hitbox, and a marble's skin never changes how it falls.**

**Column skins.** A live Zigzag's second column wears the partner of its first column's skin, as the reference pairs its columns (Gold and Copper with Chrome Device, Silver with Dark Housing); a second-column platform given another skin keeps it. Flatten keeps the partner skin as the piece's own, which isn't a change on the Theme row and stays on Reset.

**The skin picker** opens from the Skin row with the theme's skin first (**Theme: Gold Plate**), then every Pack's skins in one grid, Starter's first; a hovered tile's box names its Pack and opens it in Packs. A Pack's or the project's skin dragged out of the picker onto a piece in Film's preview selects that piece and dresses it. A skin of an imported Pack this Mac doesn't have shows only while the project wears it; its box reads **Autumn Pack · Not on This Mac** and imports it. **Select Same Skin** (Edit menu, ⌘K, right-click in Film) selects every body showing the same skin, as Figma's Select Matching Layers does, and the selection's Skin row then changes them all. In Blender, bodies in the same unedited skin at the same size share one mesh.

**Skin properties** share names across skins (words.md, Concepts): **Color**, **On Hit**, **Glow Color**, **Variant**, and any property an agent-made skin declares, each reading its value, gray while it is the theme's (or the skin's own default), with a reset once set. A library skin on platforms also has **Fit**: **Stretch** fills the platform, **Keep Proportions** scales it evenly to the platform's smallest size, centered on the face the marble strikes; Fit is never shown as a change.

**On Hit** is what a body does when it is struck, with the settings of the one chosen in a sub-panel of its name. A theme sets it for every body of a kind, so one choice lights a whole film.

- **Light Up**: the piece turns to its light's color and gives it off, and stays lit, so the played notes leave a trail. Glow Color (Skin, Marble, Custom), Glow, Fade In, and Until (End of Film, or Next Marker, where every piece goes dark again).
- **Flash**: the same light gone after its Decay, 0.4 s at most, since longer ones blur a fast run; Glow Color and Strength.
- **Press** and **Wobble** move a platform's bar. **Squash**, a marble's, flattens it at each hit and lets it spring back, with Strength and Decay.

**Contrast.** Marbles stay at least 3:1 from their wall and their pieces in every theme: the theme's default marble is pearl on a dark wall and the band's hue made deep on a light one, whichever contrasts more. Studio's marble is **Deep Glass**, the reference's deep blue hero in the marble's color.

**Pegboard** is a clean toy render after [marblie](https://github.com/younghoonam/marblie): a pale warm pegboard with small soft peg holes, matte pastel pieces on pale birch posts, and a bright even light whose soft shadows fall down and a little to the left. Platforms float just off the wall on a birch rod; rails, Curved Rails, Switchbacks and the Bowl are the **Silver Rail**, two soft satin silver wires tied every 2.5 cm, held on posts every 8 cm. One marble's pieces mix sky, orange and butter piece by piece; with several marbles each marble's pieces wear the swatch nearest its color (sky, orange, butter, coral, mint, lilac), so the runs read apart. Its marble is a smooth toy ball in the marble's hue made deep, 3:1 from the wall and every swatch.

**The Christmas example** wears Studio with the Christmas Pack's Gift platforms and Candy rails, Deep Glass marbles, Particles and a Scatter of the Pack's Decor.

### Packs

A **Pack** is only the file: a `.marblepack` that brings themes, skins and Decor as Blender assets, a `.blend` with packed textures and a manifest the app reads without starting Blender. A project's assets folder is also a Blender asset library. The four Packs MidiMarble comes with are always there, like Blender's Essentials library; others are imported or made with New Pack… once per Mac, never per project, and show in every project's Themes, Insert and pickers. There is no Add or Use step.

| Pack | Holds |
| --- | --- |
| **Starter** | the Pegboard theme; the None skins, Pegboard, Wood Plate, Silver Rail, Wood Rail, Wood Tunnel, Wood Windmill, Wood Bowl and Glass; the Plain, Plaster, Pegboard and Grid walls; Sphere, Ring, Cube, Particles, Burst and Color Wash |
| **Studio** | Studio ("Plaster wall, gold platforms and warm studio light"), Gold, Copper, Silver, Gold Plate, Copper Plate, Chrome Device, Dark Housing, Chrome Rail, Frosted Tunnel, Gold Windmill, Chrome Bowl, Deep Glass, Metal |
| **Neon** | Neon, the Neon platform, Glow Rail, Glow Tunnel, Glow Windmill, Glow Bowl, Magic |
| **Christmas** | no theme; Gift, Candy Rail, Green Glass, Red Bauble, Gold Bauble, Gold Snowflake, Fairy Light, Gift Box, Star |

- **A new project wears Pegboard,** Starter's theme, so it opens the same on every Mac. Pegboard is also Track's look.
- **Import Pack…** (File menu, ⌘K, the foot of Packs) takes a `.marblepack`, like Ableton's Packs; it stays on this Mac for every project, read-only, and changes nothing open. **Remove** on it in Packs takes it off this Mac; projects keep what they use from it. A Pack made with New Pack… on another Mac comes in read-only too.
- **Each Pack carries an `AGENTS.md`**, look notes for agents: mood, palette, which skin goes on what, what reacts, what to avoid and how to make a similar look, and may carry `references/` stills. Agents get every Pack's notes with its themes. New Pack… starts them from what the film wears (its render, wall, skins by part, Decor and Image), and the person finishes them with the mood and what to avoid. A Pack can't take the name of one MidiMarble comes with.
- **A project copies what it uses,** so it stays portable: one wearing an imported Pack this Mac doesn't have keeps rendering from what it copied, and its items sit under "Autumn Pack · Not on This Mac" with **Import…**. Built-in themes and skins are drawn by the app, so they always render; only a theme the app can't draw at all, such as one a newer version made, shows Pegboard, with a notice naming its Pack.
- What an agent adds with `add_asset` reads Made by Agent.

### Text

One **Text**, a kind of Decor, like Blender's one Text object. **Add Text** (T, or Insert's Text tile) waits for a click on the wall, like Figma's text tool, and is selected with its text ready to type over. Its **Place** says where it is, as Unity's canvas does with World Space and Screen Space - Overlay:

- **On the Wall:** among the pieces, lit like them, a native Blender text. **Size** is the letter height in centimeters; Position and Rotation are Decor's.
- **On the Screen:** flat over the film, like a video editor's title. It stays in place and sharp while the camera moves, and depth of field, Bloom and the lights never touch it. **Style** says where it sits and, while its times are still the style's own, when it shows: **Caption** near the top for 3 s from the playhead, **Song Name** in the upper third over the first 3 s, reading the song's name while the text is still "Text", **End Card** centered over the last 3 s. **Size** is a share of the frame height. It is bold with a thin dark outline and a soft shadow, or on a soft dark **Plate**.

**Color** without its own reads navy on a light wall and white on a dark one. White and soft colors come out exactly; a strong bright color, such as a pure yellow, reads paler in Blender's picture than in the app's look, since the film's view transform has no such color. Changing Place keeps the words and color: onto the screen a Text becomes a Caption, onto the wall it lands in the middle of the frame. Text on the screen has clips on the timeline's **Text** row, to drag and trim. Blender fades a timed Text over 0.25 s at each end and draws Text on the screen in every frame it renders: preview, Draft and Final.

### Timing

Everything timed in the film is timed one way, as in Blender's one timeline: Decor's **In** and **Out** (a Text's too), an object made in Blender's, and a Shot's **Time**. Type a time, or open the field's anchor menu, like connecting a clip in Final Cut, and choose **Note at Playhead** or a **Marker**. A time at a note or a Marker moves with it, so with its song when the song moves or its start is trimmed; the line under the field says "At Drop + 0.20 s", and typing a time then changes how far after. **Time** in the menu makes it plain seconds again. Deleting the note or the Marker never deletes what was timed to it: the time stays where it stood, in seconds, and a notice says so.

### Decor

Decor dresses the film and never collides: the simulation doesn't read it, so it can't change a note. Dragged out of Insert, or armed by its tile, an item shows its ghost under the pointer over the preview at its real size, where the drop or click places it; an effect, which has no place, shows none. Film only: a **Decor** group in Layers, one layer per item, with Moves With, Position, Scale, Rotation, In and Out and no skin. Insert's Decor is one grid: Starter's Sphere, Ring, Cube, Particles, Burst, Color Wash and Text first, then what the other Packs bring, each tile's box naming its Pack.

- **Moves With** a body or the Camera, like a child in Blender's Outliner or Unity's Hierarchy: its row sits under that piece or marble in Layers, or under the Camera, and its subtitle reads "Moves with Platform 3". Its Position is then from the piece's center in the piece's frame, so it turns with it; from a marble's center, never rolling with it; or from the frame's center. It keeps its own size and is deleted with its piece or marble. The inspector's **Moves With** row (None, Camera, the marbles, the piece) changes it, keeping where it shows at the playhead.
- **A body's Decor panel** lists the Decor that moves with it, each row opening that item's inspector, and **+** adds one from Insert's Decor, centered on it; with none it is only its title and +.
- **On Hit**, as a skin's, makes Decor react: its **Reaction** is None or **Pulse**; Pulse adds **Reacts To**, which starts at what it moves with (by name) and else offers a marble or a Marker. It swells by its Amount on each note, or once at the Marker, and settles within its Decay: the notes time it.
- **Burst** throws a few sparks where a marble hits, every few hits (**Every**, 4 by default) of each marble or of one, or once at a Marker: Count, Color (each marble's unless set), and Size and Decay under Sparks, in its **Burst** panel. It has no place on the wall. Bursts are for accents; on every hit they fill a fast run.
- **Color Wash** is a colored light over the whole picture from its In to its Out, so two Markers wash the stretch between them: Color, Intensity and Fade, 0 for a cut. It shows in Blender's frames.
- **Particles** move with the Camera, because the camera turns as it follows the run: they drift in front of everything and always fill it, with Color, Density, Size and Speed. They fall the same in every render.
- **Path awareness.** Decor a marble's path crosses carries the tip "Overlaps Melody's path" as the amber mark in its inspector header and on its Layers row; the mark's popover offers **Move Clear**, the shortest move clear of every run and piece. Tips count with the export sheet's tips, never with the note summary's problems.
- **Made in Blender.** An object added directly in Blender (lights and cameras aside) is Decor with the origin "Made in Blender". It takes Hide, In and Out as keyframes on its own visibility and gets the overlap tip, but the app never moves or deletes it.

**Array and Scatter** arrange Decor as one thing, live as Track's Patterns are: a row in Layers with its shape's icon and its items under it, closed until opened. A click on one of its items in the preview selects it whole; a double click, ⌘-click or the item's Layers row reaches the item, whose inspector reads "Part of Array" and nothing more, since each change makes its items again in place, one Undo step. A drag on a reached item moves its Array, and Delete says "Part of Array." with **Flatten**. A Decor Group's item selects the same way and, reached, edits on its own.

- **Array**, as Blender's Array modifier repeats: **Layout** (**Line** or **Zigzag**), the items it repeats in turn as toggles, **Count**, **Width**, **Height** (Zigzag), then its start's Position with **Scale** and **Rotation**. It drags whole on the preview.
- **Scatter** fills the free wall the camera shows in the frame's side bands, clear of every path, piece and the other Decor, keeping the middle clear where the run passes: its items, **Density** and **Scatter Again**. The same settings land in the same places.
- **Making one:** **Add › Array ▸ Line or Zigzag** and **Add › Scatter** (also on the Decor row's and the empty preview's right-click, and ⌘K **Scatter Decor**) use the selected Decor, else the items last scattered, else Starter's, and select it. An Array of selected Decor takes their place from the first one's spot; a new one starts left of the frame's middle at the playhead. **Make Array** (right-click, ⌘K) turns the selected Decor into an Array.
- **Flatten** (⌥⌘B), like Blender's Apply, keeps the items in a plain Group with its name, which ⇧⌘G takes apart; ⌘G groups loose Decor by hand.

### Camera

The default camera is a native Blender camera with baked keyframes:

- It follows the smoothed run from above and to the left, so bars show their tops and fan out from a point just beside the frame (references.md). Its target leads the marble, it barely rolls, its zoom changes slowly and every marble that plays stays in frame; a finished marble counts until 0.6 s after its last note.
- **Shots** are markers with eased transitions. A shot's **Framing** pop-up scales whatever the rig frames then (Wide 1.6×, Normal 1×, Push In 0.7×, Close-Up 0.45×), and its Distance holds the exact value, reading Custom when it is the shot's own. A Push In or Close-Up frames the leading marble alone. A shot holds for its Hold, 2 s when new, then eases back; Hold 0 keeps it to the next shot.
- **The ending:** after the last struck note the camera settles on the last stretch, so the film ends on the final pieces, or with Bowls on the catch.
- The wall is generated to cover everything the camera sees; a wall edited in Blender is left alone.

The Camera layer's inspector has a **Follow** panel: **Follow Marbles** (on by default) and Distance, with **Turn**, Tilt and **Sway** in its **Orbit** sub-panel; new projects stand it at Distance 0.55, Turn 95° (32° right of straight on), Tilt 0.56 and Sway 0. Off, the camera is the person's, moved in Blender, and the panel holds only Open in Blender. With the Camera selected in Film, dragging the preview orbits it, like Blender's Lock Camera to View, one Undo step per drag. Sway 0 % keeps the wall upright, like the reference; at 100 % the frame leans, so a run down the wall reads as a diagonal. Changing the camera in Blender takes it over: a notice says so and Follow Marbles turns off; turning it on again discards the change.

### Preview and export

**Two looks,** like Blender's Solid and Rendered shading: the app's look, Track's pale Pegboard board with its toy-colored pieces and marbles in their color, and Blender's look, the film's theme, skins and lights.

**Background render.** Film shows Blender's look by default: while the person isn't working, Blender renders small Eevee frames from where the playhead rests, ahead first and then outward, like Final Cut's background render. It runs at low priority and only while the person is idle: any press, drag, key, scrub, edit or playback pauses it, and it goes on 1.5 s after. It never chases playback, so what's rendered is one stretch around the latest pause. The render bar under the ruler is green over rendered frames. Any change starts again from the playhead; undo brings back frames already rendered. **View › Rendered Preview**, on by default, shows these frames, and so does **Rendered** on Film's shading switch in the canvas corner, as Blender's viewport header has it, with **Overlays** beside it for Selection and Hitboxes; **Solid** shows only the app's look and nothing renders in the background. Where the playhead rests Blender also renders a sharp still, which shows in place of the frame once it's there and dims a little while Blender works. Blender's pictures cover the app's look, and the selection, hitboxes, placing ghost and drop outline lie over them as over the app's look. Overlays off leaves only the film's own picture, in Solid or Rendered. While a film exports the background frames stop, so Blender renders the film alone, and they go on from the playhead after.

**The app's look,** like Final Cut's proxy playback, stands in wherever Blender's frames aren't there: Track's Camera view in the app's look, whatever the theme, without Track's editing helpers. Film's own layers lie over it plainly: Text on the screen as the film draws it, wall Text as text, Decor as simple shapes in one neutral color, an asset from a Pack or the project (see-through fog among them) as its box in a light tint with a thin outline, so it reads as a thing yet never covers the track, Particles as flakes, Made in Blender objects as dashed outlines; lights, reactions and Image show only in Blender's frames. Picking, selection, drops, scrubbing and playback work the same.

**Export.** The timeline is the film: 0 is its first frame. To start later, move the song. Two qualities:

- **Draft** (720p, 30 fps): the same scene, camera, frames and soundtrack in the film's own look, with glow, Bloom, mist and reactions, at fewer samples, so a 20 s film takes a few minutes and shows what Final will apart from size and a little grain.
- **Final** (1080p, 30 fps, Eevee): the film. Other renderers and sizes are Blender's, through Open in Blender.

**The sheet.** Export Film… (⌘E) opens a sheet with the quality (remembered per project, Draft until chosen), the file name and an estimated time. While **Repeat Range** is on, a **Range** row offers **Entire Film** or **Repeat Range · 0:12.00–0:16.00** and opens on the Repeat Range, like Logic's bounce of the cycle range; that film is named for it, "Song 12-16s.mp4", so it never replaces the whole film. The estimate comes from the last film of that quality on this Mac, scaled by how long this scene's background frames take, and says what it comes from; while rendering it counts down, then follows the render's own pace.

**The preflight** checks the current run, like Final Cut's share warnings with Xcode's issue list, behind a summary ("115 of 115 notes on time" or "3 issues · 1 tip"):

- **Problems** are physics, a marble out of frame for 1.5 s or more while it plays and a Text on the screen wider than the frame. A marble plays up to 0.3 s past its last built note, so while a track is built note by note its fall past the end isn't out of frame.
- **Tips** are shorter stays out of frame, Decor over a path, a long fall, and the first frame's facts: the melody under 5 % of the frame width or out of it, fewer than 6 pieces in frame, or a marble, the first piece or a Text in the bottom fifth, where YouTube's buttons sit.

One count everywhere, like Xcode's issue navigator: the note summary in Track, the one in Film and the sheet count the same Problems and tips and lead with the same mark, red for a Problem, else the amber triangle for tips, else the green check. Open notes are listed in the sheet but not counted. Choosing a problem from either summary goes to its workspace; clicking one in the sheet switches to Track and selects it.

Beside the summary is the first frame, rendered by Blender. Issues never block: the default button reads Export Anyway. The sheet can be hidden while it renders. A finished film plays in the sheet with Show in Finder. Films render into the package's `renders/` and are copied where the save panel chose.

**Sound in the film.** The marble whose notes sit highest is the melody: the other marbles and Backing play 10 dB under it and lose what's under 150 Hz, in the preview and the film, as phones reproduce little down there. A Level chosen on a marble or Backing wins. Every film is brought to −14 LUFS with its true peak at −1 dB, one gain over everything plus a limiter, the same for Draft and Final.

## Agents

There is no chat in the window. The person chats in their own Claude Code, Codex or Claude app, which works in the open project through MCP with the same commands a person uses. Edits show live, each one named Undo step ("Agent: Place Platform"), in Edit › Undo and its notice.

- **The Agent button** opens a small menu: who is connected, Connect Claude Code, Connect ChatGPT and Codex, Copy Command for Other Apps, Enable MCP and Show Agent Folder.
- **Connecting is a click.** Enable MCP is on by default. A Connect row runs that app's own command in the background and turns Enable MCP on; it reads **Disconnect …** while that app lists this copy. If the app can't be found, a click copies the command.
- **While a call runs,** the notice says what it is doing ("Agent · Placing Platform 12") with **Stop**; reads don't show it. Stop ends a running Build Entire Track, Fix or export and turns away waiting calls; what's done stays. Meanwhile the person can look, scroll, play and press Stop, but an edit does nothing and shakes the notice once, so the agent's step stays one Undo. If the person is mid-drag or an alert is open, the agent waits briefly or is told to try again.
- **What an edit changed flashes:** an accent outline on the piece and its row in Layers, fading in about a second.
- **"This" is the selection:** `get_state.selection` resolves it, including a note's platform and a piece's note.
- **The agent folder,** the project's `agent/`, opened by Show Agent Folder, holds the agent's files: `agent/references`, images and words for the film's look stored with `agent.setReferences`, with no panel; and `agent/scene.py`, a Blender script for what Decor and skins can't do, which Blender runs after every sync into its own **Made by Agent** collection.
- **Themes and Packs:** `get_state.themes` lists every theme with its Pack and description and `applyTheme` wears one; `list_commands.themes` adds each Pack's `AGENTS.md`, so an agent reads a look's intent before dressing a film in it. `film.importPack` and `film.removePack` do what Import Pack… and Remove do.

## Ownership

| App owns | Blender owns |
| --- | --- |
| Piece holders, transforms and motion | Skins, materials and textures |
| Marble and windmill keyframes | Lights, world, particles and effects |
| Triggers, timing, frame rate and audio | Decorations and compositing |
| The generated camera rig until the user takes over | The camera after the user takes over |

App-owned objects live in a managed collection with locked transforms, each **Linked** (the app drives it) or **Changed in Blender** (Blender owns it and the app stops changing it). Discard Blender Changes gives it back. Blender changes never sync back automatically, since physics changes timing, which only Track can show. A deleted piece deletes its skin, unless the skin was changed in Blender.

## Project file

A project is a `.marble` package, a folder shown as one file. Every path inside is project-relative, so moving the package moves the project. It holds the project JSON, `scene.blend`, assets and the `agent/` folder. The `.blend` embeds a copy of the JSON so the scene keeps its context alone; the JSON stays outside so the app opens projects without starting Blender.

## Color and notices

**A marble has one color; on other layers a color is a label.** Clicking a layer's icon or dot opens the system color picker. It organizes the project like Blender's collection color tags: the icon, timeline row, note marks and run wear it, and in Track the marble wears it and its pieces the toy swatch it gives them (Themes and skins, Pegboard). A piece without a marble is plain Pegboard wood. A marble's color is its film color too: a skin with Color Marble shows it on the marble and the pieces it plays. On any other layer a label shows in Film only on the skin None.

**Notices** sit at the bottom center of the canvas, above the transport and above the bar when it shows, in both workspaces (words.md, Patterns).
