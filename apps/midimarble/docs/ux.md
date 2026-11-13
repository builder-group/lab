# MidiMarble UX

MidiMarble is a marble track builder whose tracks play music. A run looks satisfying in short-form video because its visual rhythm follows the musical rhythm. The app owns music and track building. Blender owns the look and the final render.

One project serves two kinds of people:

- A beginner composes a track in the app, styles it through presets and agents and renders without opening Blender
- An advanced user opens the same scene in Blender at any time and changes anything the app does not own

The app is fully offline. It uses tools installed on the computer: Blender is required, and an agent is the person's own Claude Code, Codex or Claude app, connected through a local MCP server. There is no account or cloud storage. The app targets macOS.

Names and strings are in [words.md](words.md), how the window looks and the keys in [design-language.md](design-language.md), how it's built in [architecture.md](architecture.md).

## Making a short

1. **Start:** Import Song… on the start window, or drop a MIDI file on it. A MIDI file's import sheet gives the melody a marble and makes the other notes Backing; a recording comes in as it is, and **Split into Parts** on its right-click menu finds what each instrument plays so a part can get a marble (Songs and notes). The project opens unsaved on its first note, with the bar under it.
2. **Track:** Return accepts the bar's Next, what Build Entire Track would place there, and moves on. Tab opens the dropdown for the other kinds (The bar, Patterns). Build Entire Track (⇧N) builds every open note at once, each marble from a short start Rail into a Bowl.
3. **Check:** Space plays. The note summary in the timeline header reads "115 built · all on time" when every note plays; otherwise it, the bar's mark or the inspector's mark leads to what's wrong and its Fix (Recovery).
4. **Film:** pick a Theme in the Scene's inspector and skins under Appearance, then add Decor, Text and shots (Film, Camera). Blender renders its look in the background; until a frame is there, Film shows the app's look.
5. **Export:** Export Film… (⌘E). Draft checks motion and timing in about a minute, Final is the film. The sheet's preflight lists problems and tips, and the finished film plays in the sheet with Show in Finder.
6. **Keep it:** ⌘S asks where to save the project; after that it autosaves.

## Window

A window holds one project; there are no document tabs. The title bar shows the project title, Home back to the start window, the Track and Film switch, the panel toggles, and the project's actions in both workspaces: the Blender button (Open in Blender, Restart, Show Log), Agent and Export Film….

**Start window:** New Project, Import Song… and Open Project…, then recent projects and the examples as one gallery, like GarageBand's templates; a file dropped anywhere starts a project named after it. The examples are finished projects to play and pull apart, like Logic's demo songs: small playgrounds, each a few seconds that teach one thing, then one finished film:

- **First Notes:** the first line of Jingle Bells on one marble, built; a selected note shows what the bar offers there.
- **Zigzag:** twelve fast even notes on one Zigzag; select it to change its Width, or Flatten it.
- **A Rest:** two runs of notes with a rest between, bridged by a Curved Rail.
- **Two Marbles:** "Jingle bells, jingle bells", Melody and Bass each on a marble, built, in Studio: the example that teaches the look, its tooltip pointing to the Theme row in Film.
- **From a Recording:** a recording and a marble with the 16 notes it suggests, built; tapping T adds notes of your own.
- **Christmas:** the whole Jingle Bells on two marbles, built, dressed with the Christmas Pack and captioned.

The playgrounds wear Pegboard, as a new project does; Two Marbles and Christmas wear Studio's look. Each opens unsaved in Track, built and calm: every note on time, with no Problems or tips. Its tooltip says what to try. A still of each, from a Draft, stands for it.

Every command is in the macOS menu bar and ⌘K (design-language.md, Commands). Pieces are named per type in time order, marble after marble, and a new piece continues after the highest number in use. The frame is 9:16 by default and can be changed; Track's framing checks use the chosen frame.

**Ways back.** Undo and Redo name the step ("Undo Move Platform"). Revert to Opened… is one more Undo step. The first save after opening keeps the overwritten file as `project.json1`, like Blender's `.blend1`. ⌘C and ⌘V copy pieces and Decor, also into another project; a tied piece pastes free, clear of the run like Duplicate.

**Hiding.** Marbles and the Wall have an eye in Layers. A hidden layer leaves the views for this session only, never the film; a marble's eye hides its pieces too. While one is hidden Film's preview is the app's look. Only Decor's eye is saved and leaves the film.

## Onboarding

The same window serves a beginner and a power user; there is no Beginner mode. Help never blocks the window.

- **New projects and examples open unsaved,** like an untitled macOS document. The host keeps one in a temporary place (`Unsaved Projects` in the app's cache) and autosaves there, so a relaunch reopens it; it is never in Recent. Save asks where and moves the package there; it then autosaves like any project. Closing one with changes asks "Save changes to Jingle Bells?"; an unchanged one closes silently. Quitting doesn't ask, because it reopens at the next launch.
- **Quick Help** (⇧⌘/) labels the window's regions in place and explains the control under the pointer with its own tooltip. The window stays usable, and it is off at launch.
- **Empty project:** with no song and no notes the wall shows **No Song Yet** with Import Song…, and Add Marble when no marble is left. Notes don't need a Song: T adds one at the playhead while stopped and taps along while playing.
- **First-run hints:** at most three one-line hints, each shown once where the next step is, with no ×: each goes once its step is done. Beside a fresh recording with no notes on a marble, "Right-click the song to split it into parts" until a song is split or a marble has notes; with a song and no notes, "Press T to add a note at the playhead, or play and tap along with T" until a marble has notes or a song is split; once an edit leaves every note on time, "Switch to Film to choose a theme and export" until Film opens. An imported song needs none, as it opens on its first note with the bar. Seen hints are remembered across launches; Reset Hints shows them again. Hints wait while Quick Help, a menu or any notice shows: after Build Entire Track its one-line report comes first, and the Film hint once the report is closed.

## Track

Track is the editor: full direct control and a deliberately small set of pieces, on an open canvas like Figma.

### Canvas

- **Everything is an element** to add, select, move, rotate and delete. Add Marble (O) places a release point and a timeline row. Pieces are placed anywhere and act physically at once; placing on a run is a convenience. Dragging any element recomputes the run live as a what-if.
- **Dots.** Every note has a dot on the run where the marble is at the note's time, carrying its status (design-language.md, Canvas). Badges are only for what has no dot, such as Blocked scenery.
- **A note and its platform are tied, not one thing.** Clicking a dot selects the note, and the bar is on it; clicking a platform selects the platform, with Plays linking to the note. Dragging from a placed dot moves the platform: a drag on the wall never changes the music.
- **Arrows have one meaning each.** ← → move: the bar's ◀ ▶ while it shows, otherwise note to note on the marble in focus or from the playhead. ↑ ↓ always tilt the selected platform or the selected note's platform (⇧ 5°); a quick run of presses is one undo step.
- **⌫ never takes music first.** While the bar shows on something built, ⌫ is its Remove, as a hint first; the note stays. A selected platform goes and its note stays. A selected note goes off its marble with its platform; while the project has a song a pitched note becomes Backing first, so only a second ⌫ deletes it. In the piano roll, and with **Delete Note**, the note goes. A marble goes with its pieces and notes in one step, except a MIDI song's notes, which become Backing (Delete Marble); the last marble stays.
- **The next step is on screen.** After tapping stops or a song is imported, the wall glides to each marble's next open dot if it is out of view. Framing always keeps clear of the corner group and the bar.
- **A drag keeps what a platform plays** (Editing earlier pieces). Only Detach, ⌥ or a drop more than 25 cm from its note frees it, with a notice and Undo.
- **A duplicate never changes the run.** ⌘D puts copies on the nearest spot clear of every run and piece, checked with a what-if; failing that beside the run, with a notice; if even that breaks notes nothing is copied. A note has one platform, so a copy never plays it.
- **Two ties, both optional.** A piece that **Moves With** a marble is tied to a moment of its run and moves with upstream edits, playing nothing; the moment is stored against the marble's note before it, so a marble needs a note for it. A platform that **Plays** a note is tied to its dot, the only tie that sounds; clicking a dot with the Platform tool or dropping a platform on a dot makes it. **Detach** keeps the piece where it is; there is no separate pin. Windmills, rails and tunnels never play notes. A piece tied to nothing offers **Play a Note…** and **Move with a Marble…** in its menu.
- **Rail tool** (B, U for a tunnel), like Figma's pen; points stay editable, and a path drawn from a point on a run follows the marble there. The inspector's Rail | Tunnel switches a path piece in one undo step, keeping its path and tie.
- **The bar is the one way to build a note.** Nothing else on the wall adds a piece except the tools and Insert. A with a platform selected is Fix for it, as a hint first; with nothing selected, the whole run.
- **Transport lives in the timeline,** like Logic's control bar (design-language.md, Timeline). A typed time or a step to a note glides the marble there into view at the same zoom. With Keep in View off, playing and dragging the playhead never move the wall.
- **Zoom to Fit (⇧1) shows the run, not the film length:** the releases, the pieces and the dots up to each marble's last placed note and the next open dot.
- **Views** (design-language.md, Canvas): 2D to edit, 3D to look around, Camera through the film's camera. Track draws pieces as their hitboxes. Film is where framing is judged, so framing problems open Film with the Camera selected.
- **Keep in View** (F), like Logic's Catch Playhead, is off by default and remembered per project on this device, never in the file. While on, the view glides with the focused marble whenever the playhead moves, never changing the zoom. Panning or zooming by hand turns it off.
- **Snap** (⇧⇥), on by default in 2D, pulls a dragged piece to notes and marbles; holding ⌥ while dragging skips it.
- **Gravity** is a project setting in Track's Scene (0.05 to 2, default 0.25). Lower gravity gives smaller hops and denser columns with every note on time: about 10 bars in frame on `reference-20` against 6 at 0.5. Very fast rhythms need care at the default (references.md, Measured limits). Gravity is never changed for you, since it sets the film's pace.

### Songs and notes

A note belongs to exactly one place: a marble, which strikes it, or **Backing**, heard in the film with no piece. A split recording's parts suggest notes too, which stay the parts' and are never Backing; each is played by one marble at most, through a note of that marble's (Parts as lanes). A project has any number of songs, MIDI and recordings alike, or none, and a marble needs none.

- **Rows** (design-language.md, Timeline): one per song on top, then a flat row per marble. A MIDI song expands into a piano roll, the one place notes are edited by pitch; a recording stays a waveform with its notes as ticks, and once split expands into a lane per part. A marble's note lasts up to 0.6 s, a Backing note up to 4 s.
- **Handing notes over.** 1 to 9 hand the selected notes to that marble and 0 to **None**, keeping their IDs, in one undo step, the same as **Played By** on a note's right-click menu and the inspector's **Marble** field. None makes a song's notes Backing ("12 notes are Backing now"). A platform goes with its note: to the other marble's run, or removed for Backing, and a notice says which. A following piece re-ties to the marble's nearest note, else it stands free. A part's notes are handed over the same way, with None in Backing's place (Parts as lanes).
- **Delete Marble** takes the marble, its pieces and its notes in one undo step, except a MIDI song's notes: they become that song's Backing again, keeping their IDs, as the song still has them, and the notice says so with Undo: "Deleted Marble 2. Its 51 notes are Backing now." A recording's notes, its beats and the notes that play a part's, which leaves those part notes free, and notes tied to no song go with the marble. ⌫ on a marble, its menu, ⌫ on several selected marbles and an agent's `removeMarble` all follow this rule; the last marble stays.
- **MIDI import** keeps every note. The sheet gives one marble to the melody (the melodic track whose notes sit highest) and makes the rest Backing; checking another instrument gives it a marble. A marble plays one note at a time at least 180 ms apart, so chords spread over marbles or keep their top note; drum tracks are left out. An agent's `file.importMidi` takes the same defaults, and `parts` checks the instruments it names.
- **Recordings** already hold the music; their notes only mark strikes. **Add 193 Suggested Notes** places notes on detected onsets. Tapping (T) records notes while the song plays and places one at the playhead while stopped; a tapped note never comes too soon to reach. A video counts as a recording: its sound is the song.
- **Adding songs.** Import Song… (⌘I), Song… under + or a dropped file. The first song releases its marble at 0 and a MIDI file's first note at 0:00.50; the next lands at the playhead. **Delete Song** removes the file and its Backing in one undo step, asking first only when Backing notes would be lost; marbles keep their notes. A MIDI file opens its import sheet with its tracks (MIDI import); a recording or video comes in as it is, with no sheet.
- **Split into Parts** finds what each instrument of a recording plays, like Logic's Stem Splitter on a region: **Vocals**, **Drums**, **Bass**, **Guitar**, **Piano** and **Other**. It is on the song's right-click menu, on its timeline row and in Layers, in the File menu and ⌘K. One song splits at a time; a notice says how far it is with **Stop**, which ends it at once and leaves the song as it was: "Downloading the splitter · 60 MB" the first time on a Mac, then "Splitting into parts · 42% · about 20 s left", about 15 s a minute of song. The window stays usable and Film's background render holds meanwhile. When it's done the song gains its parts in one undo step, opens to show them and the notice says "Split into 4 parts · 0:48" with Undo; an error says what happened and offers **Try Again**. A sung melody comes out about 70 to 80 % right and an instrument's about 90 to 95 %.
- **Parts as lanes.** A split song expands into a lane per part it has; a part the recording doesn't have isn't kept. Each lane shows the part's waveform with the notes it suggests on top as ticks, by pitch like a small piano roll, the drums as hits, with "54 notes" or "128 beats" in its header and "20 on marbles" once marbles play some. A part's notes are read-only suggestions kept on the part, never Backing: nothing drags, adds or deletes them. **A part's note is played by one marble at most,** as a MIDI note has one place: a marble plays it with a note of its own tied to the song within 20 ms and of the same pitch, or a beat without one for the drums, so another part's note struck at the same time doesn't count. Its tick is faint while free and takes that marble's color once played; should two marbles match, from old data or a note edited by hand, the first in track order has it.
  - **Selecting** works as on a marble's row, one lane at a time: a click selects a note, ⇧-click adds or takes one away, a time marquee on empty space selects the notes it spans, ⇧ adding them, and Esc clears. Starting in another lane, or on anything else, starts a new selection. Selected notes are accent yellow. With Show Part Notes off nothing is drawn, so nothing is selected.
  - **Handing them over** is the same as for MIDI notes: 1 to 9, or **Played By** on a note's right-click menu, give the selected notes to that marble in one undo step. A note another marble plays moves from it, with its platform; a free one gets a new note tied to the recording; one closer than 180 ms to the marble's notes stays where it was, the top one of notes struck together going first; notes the marble plays already stay. **New Marble** does it for a new marble named after the part, "Bass", then "Bass 2". 0, or **None** in Played By where MIDI notes have Backing, takes the notes off their marble, platform and all, and frees them. The notice says what happened, with Undo: "Bass plays 12 notes · 4 moved from Marble 1 · 3 skipped, too close to its notes", "Removed 5 notes from Marble 1". Sending notes where they are already changes nothing.
  - **The note's menu** is a MIDI note's: "Bass · Note 12 · 0:08.50", Go to Note, Play from Note, then Played By with each marble (1 to 9), a check on the one that plays the notes, New Marble and None, which frees them. No Delete Note, Rebuild From Here or platform: the note is the part's. The lane's own menu, on empty space, holds Give Part a Marble and Remove Parts.
  - **The inspector** is the note inspector, read-only but for its Played By: "Note 12" with "Bass · 0:08.50", Pitch, Time and Length as readouts, then Played By as a song note's: **Marble** (each marble, or None), **Part** Bass, and the marble's note as a link. Several notes show their count, the part, and Marble reads Several while they differ.
  - **Give Part a Marble** on the lane's right-click menu is what checking an instrument on the MIDI sheet does: all the part's notes handed to a new marble named after it, as New Marble does, so they move off the marbles that played them and the new marble plays them one at a time at least 180 ms apart: "Bass plays 54 notes · 12 skipped, too close to its notes". The part keeps its notes, so it can be given another marble later, "Bass 2", which takes them over.
  - A part's notes keep their pitch, so they read by pitch, but like any note of a recording they never sound on their own: the recording plays them.
- **Mute and Solo on a part** are for listening, like a Logic track's: the recording plays whole until a part is soloed or muted, then as the parts heard. Solo plays only that part, and nothing else unless it is soloed too; Mute plays the song without it. The song's own Mute and Solo win over its parts'. The film's soundtrack always plays the recording whole. **Show Part Notes**, on by default in the timeline's ⋯ menu and the View menu and remembered on this Mac, hides the notes on every part lane and leaves their waveforms, like Logic's choice to draw notes in regions.
- **Remove Parts** on the song's menu, the File menu and ⌘K takes its parts away in one undo step, their lanes and the notes they suggest; marbles keep the notes they were given, as the recording's beats. The notice says it: "Removed 4 parts. Marbles keep their 54 notes." Split into Parts is offered again.
- **Parts are kept in the project,** so reopening it never splits again, and splitting the same recording again in it answers at once.
- **Tied notes.** A note tied to a song moves with it; untied it is the marble's own. Imported, tapped and suggested notes are tied. The marble's **Song** field, under Timing › Song Tie, ties or detaches all its notes; detaching moves nothing.
- **Moving a song** (its clip or **Starts At**, which reads where the song is first heard, past a trimmed start) moves it, its Backing and its tied notes on a 25 ms grid in one undo step. A marble that plays only this song starts that much later, so its run moves whole, released before 0 if need be, already falling as the film opens, as a start trim moves it; a song stops only where a note it plays would come before 0. One with notes of its own keeps its release, and Problems show where it no longer fits. A recording may start before 0; what falls before 0 is cut like a trimmed clip.
- **Trimming a song,** like Final Cut's clips and Logic's regions: dragging the start or end of a song's clip, MIDI or recording, trims it, the file untouched. The ends show the resize cursor, a chip says the edge's time in the file and how many of the marbles' notes it leaves outside ("0:12.40 · 3 notes outside the song"), the drag lands on the 25 ms grid in one undo step, **Trim Song**, and Esc puts it back. A trim stays inside the file and at least 0.5 s long; dragging an end back out brings back what it hid. The Song's inspector has **Trim Start** and **Trim End**, in the file's seconds, and a reset that plays the whole file. Agents use `trimSong`.
  - **A start trim ripples,** as Final Cut's magnetic timeline does: the song moves earlier by what it cut, as Moving a song moves it, with its Backing, its tied notes and a marble that plays only it, so what it plays begins where the song began and the film still opens on the music, every run on time. Such a marble may then be released before 0, already falling as the film opens. An end trim moves nothing; the song stops earlier.
  - **Parts trim with their song,** like a clip's linked audio: their waveforms and the notes they suggest show only inside the trim, and a note outside can't be selected or handed over.
  - **Outside the trim** Backing is hidden and silent, in playback and the film, until an end comes back over it; a Backing note held past the end stops there. A marble's notes tied to the song stay on the marble and in its run, so nothing breaks, but play no sound, as Logic plays no note outside a region; they count for nothing in Fit to Song. They carry the tip **Outside the Song** on the song, "3 of Melody's notes are outside the song", whose popover in the Song's inspector offers **Remove Notes Outside the Song**: those notes go with the platforms that play them, as Delete Note takes them, in one undo step ("Removed 3 notes outside the song."), and a marble with no track then releases 0.5 s before its first note left, as after any note edit.
- **What sounds.** A marble's notes play through its **Sound**; Backing on its own channel in the song's first MIDI program when the bank has it, else piano. A note without a pitch plays nothing, and nor does a recording's note, on a marble or in its Backing: the recording plays it. A trimmed song plays only its trim, its recording and its notes alike. The same sounds render the film's soundtrack.
- **Mute and Solo** on a marble's, song's or part's row are session view state, never saved and without Undo. **What is muted is left out of the film's soundtrack**, which the export sheet says, except a part, as a recording always plays whole in the film; solo never shapes the film.
- **Timing is shown, not heard.** During playback a note's mark flashes in its status color, on its row and where it lands on the wall.
- **A missing recording is a Problem** ("take.wav is missing"); it plays again once the file is back, with no restart.
- A project without a Song works fully; Export Film… warns without blocking.

### Markers

A Marker names a moment of the film, such as the Drop or the Chorus, as in Blender, Final Cut and Logic. **M** adds one at the playhead (in Track the bar's Flip keeps M while it offers one), and so do **Add Marker** in the timeline's ⋯ menu and ⌘K. It shows on the ruler as a flag with its name, "Marker 3" until renamed: a drag moves it, a double-click renames it in place, Delete removes it, each one Undo step. Added where a song is heard, it moves with that song, through a drag of the clip or a start trim, as the song's notes do; elsewhere it stays at its time, and a removed song leaves it where it is. Markers never change a run. In Blender each is a timeline marker of the same name, and its Triggers light what hooks up to it from that Marker to the next.

### Length and ending

The person decides where the film ends, like a video timeline's end. The length is the transport's second time and the ruler's end marker.

- **It changes only when typed, dragged or set by Fit to Song,** between 0.5 s and an hour. Edits of notes and pieces never move it; **Fit to Song** is offered when the song ends more than 1 s before it or runs past it. Fit to Song reads the notes the marbles play (Backing without them), never a recording's file length, so a trimmed song's end is the film's, and its notice says where the film now ends. The first song into a project without notes sets it: a MIDI file to its notes, a recording to its end, which the notice says. Beside notes an import leaves it, and notes past the end say so, with Fit to Song. Two things stretch it because nothing could work otherwise, and say so: a Bowl placed by Build Entire Track or Add Bowl, when the film would end before the catch, and taps past the end. While tapping, playback runs on to at least 0:12.
- **The tail.** One rule (`filmTail` in `music/marble-commands.ts`): when every marble that plays last has a Bowl that catches it, the film ends 0.1 s after the last of them leaves the frame, 0.6 to 1.5 s after the last note; a Bowl that misses keeps 1.2 s (`BOWL_TAIL`); otherwise 0.4 s (`SONG_TAIL`). It is measured by a what-if, so nothing new is stored. The camera holds on the last note, so the film ends on the marble, like the reference shorts. The soundtrack fades over the last 0.4 s.

### Layers

The sidebar's Layers holds everything in the scene, like Blender's Outliner; settings that aren't things, such as Gravity and Format, stay in the Scene. The timeline holds only what changes over time, like a dope sheet: shots, songs, marbles with their notes, and in Film Text on the screen. Pieces, the Wall, lights and Decor have no timeline row.

Both tabs list in one order (words.md, Layers): Scene, Camera, Wall, songs, each marble with the pieces it plays or follows in note order, **Track Pieces** (those no marble plays or follows, which marbles can still hit), then in Film Lights and Decor. Selecting a layer anywhere selects it everywhere, and an empty selection is the Scene: a click on empty space or Esc selects it. Each layer owns its settings in the inspector (design-language.md, Inspector).

**Insert** (+ in the tool rail, ⇧I) holds what you place on the wall: the track in Track, Decor and Text in Film. The + beside each Layers heading and the timeline's + open one Add menu, like Blender's ⇧A, with what that place holds: the timeline's lists only what has a row there (Song…, Marble, Shot). In Film it holds **Decor Pattern ▸ Row, Zigzag, Scatter**, where every new Decor Pattern is made.

### Wall

The track lives on a wall. Pieces move in the wall plane, rotate only around its normal and keep a fixed distance from it; marbles are locked to the plane, which keeps runs predictable. In Track it is always the plain Pegboard, whatever its color in Film; its peg holes are a ruler at real scale and a sign that Track is a draft; nothing snaps to them. Rotation follows Figma and turns around the point the marble lands; brackets adjust to reach the wall.

### Pieces

| Piece | Kind | Purpose |
| --- | --- | --- |
| Platform | Music | The surface the marble strikes; tied to a dot it plays that note |
| Rail | Scenery | Visible path for rests and rolling |
| Tunnel | Scenery | A tube that hides the marble; length and slope set the travel time |
| Windmill | Scenery | A moving piece the marble strikes; spins with damping or a motor |
| Bowl | Scenery | Collects the marble and holds it, so the film ends on the catch |

Only platforms are music. Scenery never uses up a note: striking a windmill or rolling a rail is a contact, never a note or a miss. Scenery is free or follows a moment of a run; the windmill tool places one on the run, not on a dot, and the assists never put scenery on a note. Free and following pieces are environment any marble may strike; only another marble's music pieces, and other marbles, count as stray contacts.

Each type is one definition with a physics shape, a few physical parameters and a default skin. New projects use a kit 1.5 times the Marble Race Kit: 24 mm marbles and platforms 3 cm long and 13 cm deep, spaced as 9 cm bars (references.md). Depth is visual; the marble runs at half the bars' Depth.

**Rail.** One path or several, like one Blender curve with several splines: one row, one hitbox, one skin. **Layout** generates the paths: **Drawn**, **Curve**, **C**, **Chain** (curved turns one under another) and **Switchback** (straight legs one under another, each one bent wire so the marble rolls through the turn). Rails don't have to deliver the marble to a point: after one the marble flies free and the next platform goes where it is at that note's time.

**Bowl.** The marble drops in and stays, like the catcher in the reference short. An ordinary piece, added by hand, by an agent or by Build Entire Track, deleted the same way; no setting swaps it in. A marble has at most one, and it goes with the marble's last note, as a platform goes with its note. **Add Bowl** keeps the first spot below the last note where a what-if shows the marble landing and staying, no note breaking and nothing touching another marble or its pieces. **Place Bowl Again** sits under a bad pill.

**Release.** Each marble has its own release position and time, independent of its first note; an import releases it 0.5 s before its first note, so the film doesn't open on a long empty fall. The time is a ring on the marble's row and **Release** in its inspector, the spot its **Position** (X, Y). Moving it, pieces that play or follow a note slide with them and stay on time; free pieces stay. A release past the first note is kept as asked: those notes read Can't Reach or Missed, with Undo and Fix.

**Start rail.** Build Entire Track starts each bare marble on a short Rail, at least 10° and 6 cm, so it rolls into its first note instead of falling. It is ordinary and can be deleted.

### Patterns

A Pattern is a shape built over a stretch of a marble's notes or a rest, chosen in the bar's dropdown: **Zigzag** and **Staircase** over notes, **Curved Rail** and **Switchback** on a rest. Track only; one marble at a time. Build Entire Track places them too, as live Patterns.

- **Selecting a stretch:** drag over notes in the marble's row or a range in its Pattern strip, a slim strip above its notes, also over silence. On one note the stretch is its phrase: up to eight notes, until a gap over 1.2 s.
- **Checked before anything changes.** Opening the dropdown asks each kind in turn and greys out what doesn't fit with its reason; a row under the pointer shows its ghost. Accepting makes a Group in one Undo step. A Group's settings and agents go through the same check, with progress and Stop in the notice (⌘Z while fitting is Stop); what doesn't fit changes nothing and offers what does ("Use Notes 12–15", "Use Width 12 cm"). The verdict isn't stored: the block and inspector work it out from the run.
- **A live Pattern** is a closed row in Layers and a block in the strip; its edges resize it, which fits it again. Its inspector has **Width**, **Hop Height** and, under Limits, **Tilt Limit**, like Blender's Adjust Last Operation, keeping the pieces' skins and Depth. Fitting again, by hand or by an agent, keeps each note's piece in its skin, and a piece for a note the range newly takes in wears the skin most of the Pattern's pieces of its type wear. Its pieces don't edit one by one, like Blender's Array modifier: clicking one selects the Group, and tilting one says "Part of Zigzag." with **Flatten**. Skin and Depth stay free. Delete takes the Group's pieces.
- **A live Pattern moves whole,** by dragging one of its pieces on the wall or its block along the row. Both ask `propose` as they go: the hint shows every piece of the Pattern on the wall, in the marble's color where it plays and red where it doesn't, and a chip by the pointer says "Checking…", "Plays" or "Breaks 3 notes" with one short line why, and on the wall where the ghost's pieces off screen are ("1 more above"), in red when one of them won't play. A drop lands in one Undo step when it fits and otherwise changes nothing; Esc cancels.
- **Flatten** (⌥⌘B), like Blender's Apply, keeps the pieces and removes the Pattern in one Undo step: they stay a plain Group and nothing fits them again. Nothing flattens by itself.
- **Column skins.** A Zigzag's second column wears its first column's partner skin, as the reference pairs its columns; a second-column platform given another skin keeps it.
- **On a built song** a Pattern keeps the track's height and ends where the next note waits, so what follows stays where it can; the check says when it can't. A silence of 0.55 s or more inside a Zigzag or Staircase gets a Curved Rail fitted with the bars around it, as the reference bridges its section changes.
- **Notes before a Pattern don't have to be built:** the marble is released just above the range and the notes before stay Open. A fall of a meter or more past unbuilt notes is out of order, and the check says which notes to build first.
- **Asked values are kept.** Without a Width the app picks one that fits; a Width set by a person or agent is never changed, and a nearby one that fits is offered. The Tilt Limit is 40° unless asked otherwise. Nothing falls back silently.
- **Changing Gravity** fits every live Pattern again in one Undo step. When it would stop a note playing or add a Problem nothing changes, and the notice says so with **Change Anyway**. Changing a Group fits that marble's later Groups again when the marble now leaves it differently.

A **plain Group** has no Pattern: ⌘G makes one of the selected pieces and ⇧⌘G takes it apart, like Figma. A click selects the whole Group and a drag moves it; ⌘-click or a double click reaches one piece. A live Pattern's pieces can't be grouped.

### The bar

A track is built note by note in the floating bar at the bottom of the wall. It shows for a selected note, several notes, a rest or a piece tied to one; a new track opens on its first note. It hides while playing, dragging, drawing and building.

- **Where** (◀ 12 / 51 ▶, ← →) only moves, and stops on a long rest; a rest holding a piece selects it. **What** is the choice: on an open note or rest, **Next**, named only by what Build chose (Add Platform, Add Zigzag · 6 notes, Add Curved Rail), **Checking…** with a spinner while that's worked out, never a guess that changes; the type on something built. Its look is in design-language.md, Canvas.
- **Next is Build Entire Track's next step:** on an open note or rest it shows what Build Entire Track would place there, through the same code with the marble's own Build settings (Tolerance, Look Ahead, Variety): what fills a rest in the build's order, a Zigzag or Staircase where a stretch starts, otherwise a Platform. It never touches what's behind: pieces before the note stay exactly as they are. Pressing Next note after note builds what Build Entire Track builds, except where the build would turn or rebuild earlier pieces. There Next places nothing, and the popover says nothing reaches the note without changing the pieces before it, names the piece that sends the marble here and offers **Go to Platform 15**, where **Fix** and **Rebuild From Here** are.
- **No Adjust:** the bar builds the track. Tilt is in the inspector, on the canvas and ↑ ↓. **Flip** (M) applies only at the end of what's built and shows as a hint.
- **The status mark's popover** says what's wrong, why, from its cause ("Platform 1 sends Melody past Platform 2"), and what to do: **Fix**, **Go to Platform 1**, or a reachability fix. Going to a problem from the timeline opens it at once.
- **The hint.** The wall shows the current choice from `propose`: a chosen Platform's shape at once, then its answer with where the marble goes. Next shows nothing until Build's choice is there, as its button reads Checking… until then. Next can take a second or more where the build tries a Pattern or a rest's kinds, so the dropdown never waits for it. Nothing changes until it's accepted, and accepting applies exactly what it showed.
- **Enter accepts and moves on** in one Undo step; a press before the answer waits for it. It moves on to the next open note after what landed: after a Zigzag or anything else over several notes, past all of them; after a rest's rail, to the note it leaves open; after a change to something built, to the stop after it. N is the same, and with nothing selected opens the bar where building goes on. An Undo of what the bar landed goes back to where it stood. Esc takes back a choice, then the selection.
- **The dropdown** (▾ or Tab) offers the other kinds, each with whether it fits: on an open note Platform, Zigzag and Staircase; on a rest Curved Rail, Switchback, then Platform; on something built Change to each, Rebuild From Here and Remove; Build Entire Track last while notes are open. It opens at once while Next reads Checking…, its rows answer without waiting for Next, and choosing one stops Next's search; Esc brings Next back and asks it again. Changing a built note says first what happens to later notes ("2 later pieces change to keep notes on time."), and one that breaks notes reads Remove Anyway, never a plain accept.
- **An empty rest** gets what Build Entire Track puts there (Rests, under Recovery). A Curved Rail is one stroke where one holds the marble, up to 1.55 s of silence, kept once it lets go within 0.05 s of its time. When nothing fits, Enter opens the dropdown and ▶ goes on.
- **A Problem may be caused earlier.** When nothing placed here fits, the popover names the piece that sends the marble here and offers **Go to Platform 15**.
- **Past the built notes** the bar offers only **Build Up to Here**, which builds up to that note as Build Entire Track does in one Undo step and goes on to the next open note, past a Pattern that runs beyond it. The guide line runs on to a dashed dot where the note would be, with a chip beside it: "Note 31 · build up to here".
- **Messages never grow the bar.** What's about the note lands in its popover; accepting something with a Problem ("Add Zigzag Anyway") turns the mark red and pulses it once. Everything else is a notice above the bar.
- **The view keeps the work readable:** the note, its piece and the hint stay whole above the bar at a zoom where a platform reads, then as much of the track around as fits (design-language.md, Canvas).
- **The guide line** shows each marble's line as a quiet dashed line in its color, straight down from its release unless an agent set points. Nothing edits it in the window yet.

Three verbs build: **Next** (Build Entire Track's next step, never touching what's behind), **Build Entire Track**, **Build Up to Here** and **Rebuild From Here** (the build over a stretch), and **Fix** (mends what's broken, keeping the layout). Agents ask the same through `build.propose` without a kind for Next, `build.accept`, `build.track`, `build.rebuildFrom` and `build.fix`. Assists run in their own workers, so the live run never waits, and each kind keeps only its newest question.

### Build Entire Track

In the bar's dropdown, ⌘K, the Track menu and ⇧N; `build.track` for an agent. While it builds, the wall follows the newest pieces with the last few built above them, like Logic's Catch Playhead while recording: it glides on only when the newest leaves the frame, at a zoom where a platform is 25 to 28 px. When it ends, the playhead is at 0:00 and the wall shows the start of the track at a zoom that reads, clear of the report, as a project opens; ⇧1 shows the whole track. The report is one line, "Built the track: 51 of 51 notes on time, 43 pieces.", with the rest behind Details: notes that need attention, turned platforms, a longer film. While a build follows, no earlier piece is cut by the top edge. The run still to come is the marble's track a step quieter, never as pale as a hint. A person's own pan or zoom during the build stops the following and the final framing until the next build. Build Up to Here follows and ends the same way. Reduce Motion jumps instead of gliding.

It works like a patient person. Marbles are built together in time order, so each keeps clear of the others. Each step takes the first option that keeps every placed note on time, every marble on its own pieces and the next dot in its band near the shared pace: a rail for a rest; where a stretch starts (the first note, after a rest or a Pattern) a Zigzag over up to 8 notes, then a Staircase, each only when it keeps the marble near its line and the next notes buildable; then plain placements and a wider search. When none does it turns earlier platforms or backs up; only when that keeps failing does it start over with the releases moved a few millimeters, and only in a song's first 40 s; further in it leaves that note for Fix and goes on. A marble's **Build** settings steer it and Next alike.

- **It shows the work:** pieces appear as found, and the notice reads "Building track · 42 of 115 notes · about 40 s left" with Stop.
- **One undo step,** finished or stopped. Stop or any other edit ends it; what it built stays.
- **Your pieces stay.** A placed piece is turned only when nothing else solves a note, and the notice says so. Pieces are never removed.
- **It finishes.** A note nothing solves gets the flattest tilt that plays it, or stays open, and the notice names those notes with Fix.
- **It refuses at once what can't fit.** Before placing anything it checks the releases against the frame: a marble's first note lies below its release, and the frame holds every marble for the whole film, whenever each plays. Releases further apart than that, or one outside the frame, place nothing and the notice says which marbles, how far apart against what the frame holds, and the fix: "Melody and Bass are released 80 cm apart, and the frame holds marbles at most 56 cm apart, so the first notes of Melody and Bass would lie outside the frame. Move a release nearer the other, to within 56 cm." A release inside the frame but nearer its edge than its marble's band needs builds anyway, and the report says it may stall there. A note that lies outside the frame later names its fix the same way, or the piece before it to turn toward the middle.
- **It never hangs.** A build that places no new note for 30 s stops there, keeps what it built and says which note held it and why, always in a sentence that names the cause: the last reason its searches gave, else a release too long before the marble's first note, else that no piece tried played the note: "Stopped building at Note 1 of Melody (0:01.30): no new note for 30 s. Melody is released 1.3 s before its first note, a fall too long to aim at it. Release it about 0.5 s before the note."
- **The same project gets the same track.**

### Recovery

An edit that breaks the run offers its fix where the person is looking, like Xcode's Fix-its, so ⌘Z is never the only way out.

- **Every notice that reports an edit has Undo** while that edit is the latest. A notice with actions stays 10 s, and while the pointer is over it.
- **One Fix.** Undo goes back; Fix mends what's there; Rebuild From Here builds again. When an edit breaks notes, the bar's mark and the summary's pulse once with no notice, since the what-if said it before. A problem is said once in each place: the popovers of the inspector's mark and the bar's mark, each with Fix. Fix always reads Fix and says afterward what it did or why it couldn't.
- **Fix for the whole run** mends one problem at a time from the earliest, placing the platforms before it again and stepping back when that fails. A try is kept only when the problem moved later, no other marble lost a note and no new problem appeared. Blocked scenery gets a new bridge or moves clear; deleting is the person's call. Fix works on a copy and lands as one undo step only when the run ends with fewer problems; otherwise nothing changes and the notice says so.
- **Fix for one piece:** a platform off time is placed again; for a platform another marble hits, that marble's platform before it is tilted; scenery gets a new bridge or the shortest nudge off the runs; a Bowl is placed again. A change to another piece is refused when it breaks a note.
- **Problems are physics** (`track-problems.ts`, shared by Build Entire Track, the bar, Fix and the Problems list): two pieces closer than 1.2 cm in the wall plane, using the real skin size (bars may overlap in the film's view, as in the reference); a second strike on a platform; a roll, as a platform is for bouncing: the marble must rise half a marble radius along its normal within 0.1 s of its note; a marble passing through a skin. Rests after a marble's last note, on a rail or in a Bowl don't count. Fix puts playing first, so it can leave one of these. A bounce off a note's platform back onto the rail just left, where the marble lands and rolls or rests on it, reads "Melody bounces back onto Rail 4" on both pieces as Back on Rail, a tip outside the Problems count, since Build Entire Track doesn't avoid it yet. A graze of the rail's end, or passing close by it, isn't one.
- **Marbles may cross.** A marble stays in its band where it can; when no tilt fits there it may cross another's path, touching neither that marble nor its pieces and staying in frame.
- **Rebuild From Here** keeps everything up to a note on every marble, never turning a kept piece or moving a release, and builds the rest with Build Entire Track's logic, keeping skins, in one undo step. A person turns one platform and the track follows. `build.track {from: hitId}` is the same.
- **Rests** follow one order in Build Entire Track and Next: a single Curved Rail where one holds the marble, then a straight Rail, then the Switchback layout, then a Platform at the next note. `build.track {gapPiece}` asks one first; **Chain** is opt-in. How long a silence must be to count as a rest is in architecture.md, Builder.
- **Pieces another marble hits** show "Bass hits Rail 6 of Melody" in the list, a badge on the row and a **Hit by Bass** status mark with Fix in its popover.
- **Open notes that can't get a platform** read **Can't Reach** (words.md, Timing statuses), the popover saying why, with Move Release Earlier or Later and Make Backing where they help.

### Editing earlier pieces

**An edit does what you asked and nothing else,** like Figma or Blender. Moving or tilting a piece changes that piece and what immediately depends on it; the rest of the track stays where it is, on time. Drag, ↑ ↓, inspector values, Lands At, ⌫, Make Backing and an agent's `project.execute` all behave the same, in one undo step.

- **The next platform takes up a change.** It gets the tilt and bounce that send the marble on as before; later notes keep their run and move together, and a notice says how far. When that would leave the frame or run into something, the next two platforms take it up and nothing later moves. Nothing is said when nothing went wrong.
- **A drag keeps what a platform plays, and a drop sticks.** Within its note's reach a platform slides along its bar, changing nothing. Further, it lands where dropped and keeps Plays: the platform before it sends the marble there and the next ones take up the rest, even if that breaks later notes, which the chip says. A platform right after a Rail stays on its line. A spot that truly can't be played says why ("Platform 4 stays where it is: the marble leaves Rail 2 here."), and one out of reach goes as far as it can.
- **A break stays one problem.** When nothing takes it up, the first note the marble no longer reaches is Missed with its flight line, and every later piece of that marble waits where it was, reading **Waiting**, never folding into a heap. The notice leads with Undo and Fix. A typed or scrubbed Tilt or Move says it first and changes nothing, with **Tilt Anyway**. A live Pattern's pieces can't take up a change.
- **Fix brings the marble back:** it tilts the platforms before the break to reach the waiting pieces, else tries the whole-run Fix on a copy for up to 10 s and lands it only if every note plays.

A free piece keeps its position when the run moves. The run after the playhead is drawn quieter, so the person builds up to the playhead and goes on from there.

### Several marbles

All marbles share one physics world, simulated ahead of the playhead. Marbles can collide with each other and any piece, and editing one marble's track can change another's timing; Track reports new or removed marble contacts after each edit.

One camera frames every marble, so they stay together:

- **Bands side by side.** Each marble gets a band 0.26 m wide, about three bar lengths, side by side in release order; the import places new marbles that far apart. Each marble's assists keep it in its band. One marble's band is 1.5 film frames wide (0.49 m at the default camera).
- **Shared descent pace.** A target height that falls at a constant rate, from the default bounce at the median interval between notes, fast enough that a zigzag's bounce clears the bar it passes under (architecture.md, Frame bands and descent pace). The assists keep every marble's dots within 0.25 m of it, and the film camera follows it.

A note sounds only when the marble strikes its piece. A first contact slower than 0.3 m/s along the normal (scaled with Gravity), such as resting or rolling onto a piece, Rolls.

### Long falls

A free fall of more than 33 cm between two notes with no rail is a tip at the note it falls from: "Marble 1 falls 69 cm at 0:16: a Curved Rail fills that gap". 33 cm is half the default frame on the wall; the reference falls 4 to 5 cm between notes and bridges its rests with a wire. It isn't a Problem, since every note plays. A Pattern refuses a fall of a meter or more.

## Physics and handoff

The app owns physics. Rapier and Blender's Bullet don't give identical results, and small differences grow along a chain of bounces until the marble misses its notes, so one engine records the motion and Blender plays it back. The app writes the scene straight into the `.blend` through the running Blender worker (architecture.md, Blender bridge). Every piece has `mm_hit`, which rises to 1 when struck and decays, for reactions such as a key pressing or a light flashing; reactions never change the physics, and presses stay small so a resting marble doesn't seem to float. A deleted piece deletes its skin, unless the skin was changed in Blender.

## Film

Film is art direction: the person chooses, describes and toggles, and Blender is the editor for fine work. Film owns lighting, the wall, Text, effects, Decor and the camera. It has no transform handles, since each change needs a Blender render and dragging would feel slow and duplicate Blender.

Clicking the preview selects through an object ID pass, or in the app's look as in Track. A piece selected outside the frame moves the playhead to when it plays. **Open in Blender** (the Blender button, ⌘K) opens the scene in a Blender window. Entering Film selects the Scene when Track left a piece or note selected, so the theme is in view.

### Themes and skins

Built-in themes are starting points; a theme is a preset of ordinary parts stored in the project, a skin and property defaults per element type. A piece without a skin of its own wears its theme's. There is no edit-theme concept: changes are made on the layer itself ("From Studio" with its reset), and picking any theme, built-in or a Pack's, restyles everything except them: one rule whatever the theme's source. The Scene's **Theme** row counts them, **Studio · 3 changes**, with Reset as one undo step. Added lights and Decor are added things, not changes, and a flattened Zigzag's second column keeps the partner skin its Pattern gave it, which isn't a change either and stays on Reset. A new theme is a request to the agent, which makes it with `add_asset` and `updateFilm` and exports it as a Pack.

The Theme row opens the Theme picker, and Background under it sets the room around the wall, never seen but tinting the fill light and reflections; selecting a marble, pieces or the Wall shows **Appearance**, whose Skin row reads as every value set on a layer: the theme's skin as **Gold Plate · From Studio**, a skin of its own by name with a reset beside it, the same for the Wall, a marble and pieces. It opens a picker with the theme's skin first (**Theme: Gold Plate**), then the skins of the added Packs under a quiet heading per Pack, Starter first, then the others by name, as Figma's pickers head components by library; the tiles themselves carry no origin line. A skin of a Pack this Mac doesn't have shows only while the project wears it, under **Studio Pack · Not Added** with **Add**. The Theme picker is the same: the themes of the added Packs under their Packs' headings, and the one the film wears always. ⌥-click applies to all of a type. Skins share a few properties under the same names (words.md, Concepts): Color, On Hit, Glow Color, Variant, and any property an agent-made skin declares. A library skin on platforms also has **Fit**: **Stretch** fills the platform, **Keep Proportions** scales it evenly to the platform's smallest size, centered on the face the marble strikes; Fit is never shown as a change. **A skin never changes a hitbox, and a marble's skin never changes how it falls.**

What a piece wears is the film's, never the track's: its own skin, else its Group's, else the theme's. A selected Pattern or Group in Film shows its own Skin row, like a Figma instance's properties: its pieces of that kind wear it, the ones a refit makes later too, and a piece given its own keeps it. **Select Same Skin** (Edit menu, ⌘K, right-click in Film) selects every piece or marble showing the same skin, as Figma's Select Matching Layers does, and the multi-selection's Skin row then changes them all. In Blender, bodies in the same unedited skin at the same size share one mesh.

Marbles stay at least 3:1 in contrast from their wall and their pieces in every theme: the theme's default marble is pearl on a dark wall and the band's hue made deep on a light one, whichever contrasts more. Studio's marble is **Deep Glass**, the reference's deep blue hero in the marble's color.

**Pegboard** is a clean toy render after [marblie](https://github.com/younghoonam/marblie): a pale warm pegboard with small soft peg holes, matte pastel pieces on pale birch pegs, and a bright even light whose soft shadows fall down and a little to the left. Every part mounts to the board the same way, on birch posts that end in a small round foot on the wall: a platform floats just off the wall on the birch rod under it, and rails, Curved Rails, Switchbacks and the Bowl are one build, the **Silver Rail**: two soft satin silver wires tied across every 2.5 cm, held on posts every 8 cm. Its pieces wear the toy palette: one marble's pieces mix sky, orange and butter piece by piece, as Marblie's parts vary; with several marbles each marble's pieces wear the swatch nearest its color (sky, orange, butter, coral, mint, lilac), so the runs read apart. Its marble is a smooth toy ball in the marble's hue made deep, navy for blue, 3:1 from the wall and every swatch.

The Jingle Bells example wears **Christmas** on Studio's render look: a pale wall with the light pooled around the view, Gift platforms, Candy rails, Green Glass marbles in red and green, Particles and a Scatter of Decor. Gift, Candy Rail and Green Glass are the Christmas Pack's skins.

### Packs

Skins and Decor are Blender assets: a `.blend` with packed textures and a manifest the app reads without starting Blender. A project's assets folder is also a Blender asset library.

- **Everything comes from a Pack, and Packs work like Blender's asset libraries:** added once per Mac, in the app's settings, never per project, and every added Pack shows in every project's Insert and pickers. There is no Use step.

| Pack | Holds | On a Mac |
| --- | --- | --- |
| **Starter** | Pegboard, the None skins, Pegboard, Wood Plate, Silver Rail, Wood Rail, Wood Tunnel, Wood Windmill, Wood Bowl, Glass, the four wall skins, Sphere, Ring, Cube, Particles and Text | always, like Blender's Essentials: listed first, **Included**, no Remove |
| **Studio** | Studio ("Plaster wall, gold platforms and warm studio light"), Gold, Copper, Silver, Gold Plate, Copper Plate, Chrome Device, Dark Housing, Chrome Rail, Frosted Tunnel, Gold Windmill, Chrome Bowl, Deep Glass, Metal | added on a fresh Mac, removable |
| **Neon** | Neon, the Neon platform, Glow Rail, Glow Tunnel, Glow Windmill, Glow Bowl, Magic | ships with the app; one click Add |
| **Christmas** | Gift, Candy Rail, Green Glass, Red Bauble, Gold Bauble, Gold Snowflake, Fairy Light, Gift Box, Star | ships with the app; one click Add |

  Each theme wears its own Pack's skins and Starter's: the split follows which theme uses what. The Christmas Pack has no theme; its skins dress the Christmas example over Studio's.
- **A new project wears Pegboard,** Starter's theme, so it opens the same on every Mac. Pegboard is also Track's look.
- **Packs…** (Insert's foot in Film, File menu, ⌘K), like Figma's Libraries, is the one place: **Added**, Starter first reading **Included**, then the other added Packs with **Remove**; **Available**, the Packs that ship with the app and aren't added, with **Add**; then **Import from File…** and **Export This Look…**. A card opens its detail. Adding changes nothing visible; its items appear in Insert and the pickers under its heading.
- **A project copies what it uses,** so it stays portable: **Export This Look…** writes the current look as a Pack, always with the look as a theme, and Import from File… adds it on another Mac. A project wearing a Pack this Mac doesn't have keeps rendering from what it copied, and its items sit under "Studio Pack · Not Added" with **Add**: at once for a Pack that ships with the app, else its card. Built-in themes and skins are drawn by the app, so they always render; only a theme the app can't draw at all, such as one a newer version made, shows Pegboard, with a notice naming its Pack.
- Applying a skin to a piece type also applies it to pieces placed later. What an agent adds with `add_asset` reads Made by Agent.

### Text

One **Text**, a kind of Decor, like Blender's one Text object. **Add Text** (T, or Insert's Text tile) waits for a click on the wall, like Figma's text tool, and is selected with its text ready to type over. Its **Place** says where it is, as Unity's canvas does with World Space and Screen Space - Overlay:

- **On the Wall:** among the pieces, lit like them, a native Blender text. **Size** is the letter height in centimeters; Position and Rotation are Decor's.
- **On the Screen:** flat over the film, like a video editor's title. It stays in place and sharp while the camera moves, and depth of field, Bloom and the lights never touch it. **Style** says where it sits and, while its times are still the style's own, when it shows: **Caption** near the top for 3 s from the playhead, **Song Name** in the upper third over the first 3 s, reading the song's name while the text is still "Text", **End Card** centered over the last 3 s. **Size** is a share of the frame height. It is bold with a thin dark outline and a soft shadow, or on a soft dark **Plate**. White and soft colors come out exactly; a strong bright color, such as a pure yellow, reads paler in Blender's picture than in the app's look, since the film's view transform has no such color.

**Color** without its own reads navy on a light wall and white on a dark one. Changing Place keeps the words and color: onto the screen a Text becomes a Caption, onto the wall it lands in the middle of the frame. Text on the screen also has clips on the timeline's **Text** row, to drag and trim. Blender fades a timed Text over 0.25 s at each end, and draws Text on the screen in every frame it renders: preview, Draft and Final.

### Timing

Everything timed in the film is timed the same way, as in Blender's one timeline: Decor's **In** and **Out** (a Text's too), an object made in Blender's, and a Shot's **Time**. Type a time, or open the field's anchor menu, like connecting a clip in Final Cut, and choose **Note at Playhead** or a **Marker**. A time at a note or a Marker moves with it, so with its song when the song moves or its start is trimmed; the line under the field says "At Drop + 0.20 s", and typing a time then changes how far after. **Time** in the menu makes it plain seconds again. Deleting the note or the Marker never deletes what was timed to it: the time stays where it stood, in seconds, and a notice says so.

### Decor

Decor dresses the film and never collides: the simulation doesn't read it, so it can't change a note. Film only: a **Decor** group in Layers, one layer per item, with Moves With, Position, Scale, Rotation, In and Out and no skin.

- **Moves With** a piece, a marble or the Camera, like a child in Blender's Outliner or Unity's Hierarchy: its row sits under that piece or marble in Layers, or under the Camera, one level, and its subtitle reads "Moves with Platform 3". Its Position is then from the piece's center in the piece's frame, so it turns with it; from a marble's center, never rolling with it; or from the frame's center. It keeps its own size, never fitted, and is deleted with its piece or marble. A selected piece or marble lists the Decor that moves with it in its own **Decor** panel, each row opening that item's inspector, and **+** adds one from what Insert's Decor offers, centered on it. The Decor inspector's **Moves With** row (None, Camera, the marbles, the piece it moves with) changes it, keeping where it shows at the playhead. Insert's Decor section heads its items by Pack: Sphere, Ring, Cube, Particles and Text under Starter, then what added Packs bring under their names.

- **Text** is Decor too, on the wall or on the screen: see Text above.
- **Particles** move with the Camera, because the camera turns as it follows the run: they drift in front of everything and always fill it, with Density and Color, and Size and Speed in the Motion sub-panel. They fall the same in every render.
- **Path awareness.** Decor a marble's path crosses carries the tip "Overlaps Melody's path" with **Move Clear**, the shortest move clear of every run and piece. Tips count with the export sheet's tips, never with the note summary's problems.
- **Patterns** arrange Decor as one thing, as Track's Patterns arrange pieces, like Blender's Array modifier: a row in Layers with its shape's icon and its items under it, closed until opened. A click on one of its items, in Layers or the preview, selects the Pattern; its inspector has **Layout** (**Row**, **Zigzag** or **Scatter**), the items it repeats in turn as toggles, then a Row's and Zigzag's **Count**, **Width**, **Height** (Zigzag), **Scale** and its start's Position and Rotation, or a Scatter's **Density** and **Scatter Again**. Each change makes its items again in place, one Undo step. A Row or Zigzag drags whole on the preview. **Add › Decor Pattern ▸ Row, Zigzag or Scatter** (also on the Decor row's and the empty preview's right-click, and in ⌘K) makes one: of the selected Decor, else of the items last scattered, else of the Starter Pack's, and selects it; a Row or Zigzag of selected Decor takes their place from the first one's spot, a new one starts left of the frame's middle at the playhead. **Make Pattern** (selected Decor's right-click, ⌘K) turns the selected Decor into a Row. **Flatten** (⌥⌘B), like Blender's Apply, keeps its items in a plain Group with its name, which ⇧⌘G takes apart; ⌘G groups loose Decor by hand.
- **Scatter** fills the free wall the camera shows in the frame's side bands, beside the run and clear of every path, piece and the other Decor, keeping the middle clear where the run passes; the same settings land in the same places. Add › Decor Pattern › Scatter (⌘K **Scatter Decor**) makes one. A theme brings no Decor.
- **Made in Blender.** An object added directly in Blender (lights and cameras aside) is Decor with the origin "Made in Blender". It takes Hide, In and Out as keyframes on its own visibility and gets the overlap tip, but the app never moves or deletes it.
- Softness, Exposure and Bloom are a theme's values and Blender's, not panel rows.

### Camera

The default camera is a native Blender camera with baked keyframes:

- It follows the smoothed run from above and to the left, so bars show their tops and fan out from a point just beside the frame (references.md). Its target leads the marble, it barely rolls, its zoom changes slowly and every marble that plays stays in frame; a finished marble counts until 0.6 s after its last note
- **Shots** are markers with eased transitions. A shot's distance scales whatever the rig frames then; its **Framing** pop-up sets it (Wide 1.6×, Normal 1×, Push In 0.7×, Close-Up 0.45×), and its Distance sub-panel holds the exact value, which reads Custom when it is the shot's own. A Push In or Close-Up frames the leading marble alone. A shot holds for its Hold, 2 s when new, then eases back; Hold 0 keeps it to the next shot
- **The ending:** after the last struck note the camera settles on the last stretch, so the film ends on the final pieces, or with Bowls on the catch
- The wall is generated to cover everything the camera sees; a wall edited in Blender is left alone

The Camera layer's inspector has **Follow Marbles** (on by default) and Distance, with **Turn** (95° unless set), Tilt and **Sway** in its **Orbit** sub-panel; new projects stand it at Distance 0.55, 32° to the right of straight on and nearly level (Turn 95°, Tilt 0.56), with Sway 0. Off, the camera is the person's, moved in Blender. With the Camera selected in Film, dragging the preview orbits it, like Blender's Lock Camera to View, one Undo step per drag: the drag is the way to orbit, the numbers are for exact values. Sway 0 % keeps the wall upright, like the reference; at 100 % from above and to the left the frame leans, so a run down the wall reads as a diagonal. Changing the camera in Blender takes it over: a notice says it was changed in Blender and Follow Marbles turns off; turning it on again discards the change.

### Preview and export

**Two looks,** like Blender's Solid and Rendered shading: the app's look, Track's pale Pegboard board with its toy-colored pieces and marbles in their color, and Blender's look, the film's theme, skins and lights.

**Background render.** Film shows Blender's look by default: while the person isn't working, Blender renders small Eevee frames with the film's lights, from where the playhead rests, ahead first and then outward, like Final Cut's background render. It runs on low priority and, like Final Cut's, only while the person is idle: any press, drag, key, scrub, edit or playback pauses it, and it goes on 1.5 s after from where the playhead rests. It never chases playback, which it can't keep up with, so what's rendered is one stretch around the latest pause and playing through it changes look only where the stretch begins and ends. Playback shows these frames where they exist; the render bar under the ruler is green over them. Any change starts again from the playhead; undo brings back frames already rendered. **View › Rendered Preview**, on by default like Blender's Rendered shading, shows these frames; off, Film shows only the app's look and nothing renders in the background.

**The app's look,** like Final Cut's proxy playback, stands in wherever Blender's frames aren't there: Track's Camera view in the app's look, whatever the theme, through the same follow camera in the film's frame, without Track's editing helpers. Film's own layers lie over it plainly: Text on the screen as the film draws it, wall Text as text, Decor as simple shapes in one neutral color, snow as flakes, Made in Blender objects as dashed outlines; lights show only in Blender's frames. Picking, selection, drops, scrubbing and playback work the same.

**Export.** The timeline is the film: 0 is its first frame. To start later, move the song. Two qualities:

- **Draft** (720p, 30 fps): the same scene, camera, frames and soundtrack in the film's own look, with glow, Bloom, mist and reactions, at fewer samples, so a 20 s film takes a few minutes and shows what Final will apart from size and a little grain
- **Final** (1080p, 30 fps, Eevee): the film. Other renderers and sizes are Blender's, through Open in Blender

Export Film… (⌘E) opens a sheet with the quality (remembered per project, Draft until chosen), the file name and an estimated time. While **Repeat Range** is on, a **Range** row offers **Entire Film** or **Repeat Range · 0:12.00–0:16.00** and opens on the Repeat Range, like Logic's bounce of the cycle range: a moment at full quality before a long Final. A stretch's film is named for it, "Song 12-16s.mp4", so it never replaces the whole film. The estimate comes from the last film of that quality on this Mac, scaled by how long this scene's background frames take against the last one's, so fog or many Decor items count; it says what it comes from. While the film renders the time left counts the estimate down, then follows the render's own pace once its first frames are done. **The preflight** checks the current run, like Final Cut's share warnings with Xcode's issue list, behind a summary ("115 of 115 notes on time" or "3 issues · 1 tip"):

- **Problems** are physics, a marble out of frame for 1.5 s or more while it plays and a Text on the screen wider than the frame. A marble plays up to 0.3 s past its last built note, so while a track is built note by note its fall past the end isn't out of frame
- **Tips** are shorter stays out of frame, Decor over a path, a long fall, and the first frame's facts: the melody under 5 % of the frame width or out of it, fewer than 6 pieces in frame, or a marble, the first piece or a Text in the bottom fifth, where YouTube's buttons sit

One count everywhere, like Xcode's issue navigator whichever file is open: the note summary in Track, the one in Film and the sheet count the same Problems and tips and lead with the same mark, red for a Problem, else the amber triangle for tips, else the green check. Open notes are listed in the sheet but not counted, as the summaries count what's built. Choosing a problem from either summary goes to its workspace.

Beside the summary is the first frame, rendered by Blender. Clicking an issue switches to Track and selects it. Issues never block: the default button reads Export Anyway. The sheet can be hidden while it renders. A finished film plays in the sheet with Show in Finder. Films render into the package's `renders/` and are copied where the save panel chose.

**Sound in the film.** The marble whose notes sit highest is the melody: the other marbles and Backing play 10 dB under it and lose what's under 150 Hz, in the preview and the film, as phones reproduce little down there. A Level chosen on a marble or Backing wins. Every film is brought to −14 LUFS with its true peak at −1 dB, one gain over everything plus a limiter, the same for Draft and Final.

## Agents

There is no chat in the window. The person chats in their own Claude Code, Codex or Claude app, which works in the open project through MCP with the same commands a person uses. Edits show live, each one named Undo step ("Agent: Place Platform"), in Edit › Undo and its notice.

- **The Agent button** opens a small menu: who is connected, Connect Claude Code, Connect ChatGPT and Codex, Copy Command for Other Apps, Enable MCP and Show Agent Folder.
- **Connecting is a click.** Enable MCP is on by default. A Connect row runs that app's own command in the background and turns Enable MCP on; it reads **Disconnect …** while that app lists this copy. If the app can't be found, a click copies the command.
- **While a call runs,** the notice says what it is doing ("Agent · Placing Platform 12") with **Stop**; reads don't show it. Stop ends a running Build Entire Track, Fix or export and turns away waiting calls; what's done stays. Meanwhile the person can look, scroll, play and press Stop, but an edit does nothing and shakes the notice once: one hand on the track at a time keeps the agent's step one Undo. If the person is mid-drag or an alert is open, the agent waits briefly or is told to try again.
- **What an edit changed flashes:** an accent outline on the piece and its row in Layers, fading in about a second.
- **"This" is the selection:** `get_state.selection` resolves it, including a note's platform and a piece's note.
- **References** are images and words for the film's look in `agent/references`, stored with the agents' `agent.setReferences` command, with no panel. Show Agent Folder opens the project's `agent/` folder.
- **Packs:** `get_state` and `list_commands` say which Packs are added and which ship with the app and aren't. An agent that wears a theme or skin of one that isn't added, or places its Decor, adds it, as Blender appends an asset dragged in from a library, and the reply says "Neon Pack added on this Mac, since the Neon theme comes from it." or "Christmas Pack added on this Mac, since the Star comes from it."

## Ownership

| App owns | Blender owns |
| --- | --- |
| Piece holders, transforms and motion | Skins, materials and textures |
| Marble and windmill keyframes | Lights, world, particles and effects |
| Triggers, timing, frame rate and audio | Decorations and compositing |
| The generated camera rig until the user takes over | The camera after the user takes over |

App-owned objects live in a managed collection with locked transforms, each **Linked** (the app drives it) or **Changed in Blender** (Blender owns it and the app stops changing it). Discard Blender Changes gives it back. Blender changes never sync back automatically, since physics changes timing, which only Track can show.

## Project file

A project is a `.marble` package, a folder shown as one file. Every path inside is project-relative, so moving the package moves the project. It holds the project JSON, `scene.blend` and assets. The `.blend` embeds a copy of the JSON so the scene keeps its context alone; the JSON stays outside so the app opens projects without starting Blender.

## Color and notices

**A marble has one color; on other layers a color is a label.** Clicking a layer's icon or dot opens the system color picker. It organizes the project like Blender's collection color tags: the icon, timeline row, note marks and run wear it, and in Track the marble wears it and its pieces the toy swatch it gives them (Themes and skins). A piece without a marble is plain Pegboard wood. A marble's color is its film color too: a skin with Color Marble shows it on the marble and the pieces it plays. On any other layer a label shows in Film only on the skin None.

**Notices** sit at the bottom center of the canvas, above the transport and above the bar when it shows, in both workspaces (words.md, Patterns).
