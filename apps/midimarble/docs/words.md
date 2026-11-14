# Words

How MidiMarble names things and talks to people. Every string in the app follows this page; when a new concept appears, it gets a row here first. Built from Apple's Human Interface Guidelines (Writing, Buttons), GarageBand, Logic Pro, Final Cut Pro, Figma, Blender and rhythm-game editors. What each thing does is in [ux.md](ux.md).

## The idea in one sentence

**A song plays; marbles play its notes; you build the track they fall through; then you make the film.** Every screen should make sense to someone who only knows that sentence. Experts get depth in the same places, never in a separate mode.

## Concepts

One word per concept, used everywhere: in labels, menus, tooltips, errors and docs. The word is the one people already know from Blender, Final Cut, Logic or Figma, even when it has another meaning elsewhere in the app: a double meaning is fine where the place it stands makes it clear, as Blender's "Object" or Final Cut's "clip" are. A "Not" word below is ruled out only in the meaning its row names.

**The one-liners**, shown where people meet the concept, in ? tooltips and short helps (`concept-words.ts`), never as a new panel. A ? is kept for a concept that needs explaining; a self-evident panel has none. Track's Insert shows Track's; Film's inspector shows Skin's and Theme's.

- **Track**: what the marbles run on, made of track pieces; each has a hitbox.
- **Skin**: how one thing looks.
- **Theme**: a preset of skins and lights for the whole film; you can still change any part.
- **Decor**: extras you add to the scene; marbles pass through them.
- **Pack**: the file that brings themes, skins and decor; the ones MidiMarble comes with are always there, others are imported or made with New Pack…, once per Mac for every project.

No other word stands for these in the UI: not look, preset, style or asset. **Style** stays for where a Text on the screen sits. **From Studio** shows only on the Skin row, **Gold Plate · From Studio** (a skin of its own reads its name, with a reset), and in the picker's **Theme: Gold Plate**. Every other value the theme sets, such as Color, On Hit or a well's color, reads its value in gray with From Studio in its tooltip, and once set on the layer it reads normally with its reset. The same on every layer, the Wall's and a marble's alike.

Skin tiles, Decor items and themes sit in one grid with no headings, in this order: **Starter** first, then the other Packs by name (**Christmas Pack**, **Neon Pack**, **Studio Pack**, an imported one), then an imported Pack this Mac doesn't have that the project uses, then **This Project** (copies made with Make a Copy), **Made by Agent** and **Imported**. Where a tile comes from is in its tooltip; a tile from a Pack shows a box in its corner while hovered, named for the Pack (**Neon Pack**), which opens it in Packs, or for one this Mac lacks (**Autumn Pack · Not on This Mac**) imports it. The tile itself says only what the tooltip can't, such as "Can't be read". Everything comes from a Pack; nothing is called built-in.

### Music and notes

| Concept | Word | Not | Why |
| --- | --- | --- | --- |
| The document, as a file | **Project**: New Project, Save, Close Project | session | GarageBand, Logic, Final Cut |
| The film as a whole, selectable | **Scene**: the first row of Layers and its inspector | Project (in the inspector), World, Settings | Blender's Scene Collection |
| The music | **Song**: a MIDI file or a recording; a project has any number, or none | source, music, audio file, track (as the song itself) | "track" is what the marbles run on; a MIDI file's own tracks keep the word, as in Logic: an unnamed one reads **Track 3** on the import sheet |
| One musical event | **Note**, shown by name: "C4"; one of a marble's: "Note 12 of 51", "Notes 12 to 19" | event, MIDI note, hit object, Hit (as a noun) | keeps notes (music) apart from pieces (things on the wall). The verb stays: a marble hits a platform, **On Hit**; a label says **Struck Twice**; code and agent keys say `hit` |
| An event found in a recording | **Beat**: a note without a pitch | onset, transient, marker | "onset" is engine language |
| A note without a pitch | no Pitch row at all: timing alone, no sound | None, No Pitch, Add Pitch | a note has a pitch only from a MIDI note |
| Where a marble is at a note's time, on its run | **Dot** | ghost (in the UI), marker, landing point | a note is a dot on the wall and a diamond in the timeline |
| What a marble's notes play with | **Sound**, in the marble's inspector, with **Mute** and **Solo** on its row once it has notes that play | voice, channel, Instrument (as the row's name), Part (as the Sound row's name) | Backing has its own Sound in the Song's inspector; a Part is a split recording's |
| How loud a marble or Backing plays | **Level** under its Sound: **Auto** or a chosen level in dB; Auto reads **Auto · Melody** on top and **Auto · −10 dB** for the rest | Volume, Gain, Fader, Mix | Volume is the Mac's |
| Notes no marble plays | **Backing**: heard in the film, no piece needed, per song | dropped, unassigned, left out | musicians know a backing track |
| Which marble plays a note | **Marble** in Played By, the same field and menu for a song's note and a part's: each marble (1 to 9) or **None** (0); None makes a song's note Backing, "12 notes are Backing now", and frees a part's | Backing (as the choice), Unassigned | Backing names the notes, None answers "which marble?" |
| A deleted marble's notes of a MIDI song | **Backing** again: "Deleted Marble 2. Its 51 notes are Backing now." with Undo; "3 of its notes" when others went with it | returned, freed | the MIDI song still has them; a recording's notes and the marble's own go with it |
| A note that moves with a song | **tied** to it: its **Song** in the note's inspector, a line under it on the marble's row. **None** is the marble's own | linked, synced, attached | "Moves with Song.mid" in its tooltip |
| When a song begins in the film | **Starts At** in the Song's inspector, or by dragging its clip: where the song is first heard, past a trimmed start, like a clip's position in Final Cut | Start, Offset | Start would mean a marble's release too |
| The part of its file a song plays | **Trim Start** and **Trim End** in the Song's inspector, in the file's seconds, with a reset that plays the whole file; on the timeline by dragging the clip's ends, the chip reading the edge's time in the file, "0:12.40 · 3 notes outside the song"; **Trim Song** in Undo | Cut, Crop, Region | Final Cut's Trim Start and Trim End; In and Out stay Decor's and a Text's times |
| A marble's notes a trim leaves outside the song | the tip **Outside the Song**: "3 of Melody's notes are outside the song", with **Remove Notes Outside the Song** in its popover: "Removed 3 notes outside the song." | Out of Range, Trimmed Notes | the notes stay, silent, as Logic keeps a region's notes outside its ends |
| What a marble's notes move with | **Song** under the marble's Timing › **Song Tie**: a song, **None** or **Mixed**. **Detach from Song** is its None | Unlink, Link, group | Final Cut's connected clips: a mark where a link is, none where it isn't |
| Notes from a recording's beats | **Add 193 Suggested Notes** | Add Beats, Auto Hits | says what lands on the row |
| Finding what each instrument of a recording plays | **Split into Parts**, on the recording's right-click menu, File menu and ⌘K; while it runs the notice "Downloading the splitter · 60 MB", then "Splitting into parts · 42% · about 20 s left", with **Stop**; when done "Split into 4 parts · 0:48"; after an error **Try Again** | Stem Splitter, stems, Demix | Logic's Stem Splitter, in the words of what it gives: a part is what one player plays, and "stem" is studio jargon |
| What one player of a split recording plays | **Part**: **Vocals**, **Drums**, **Bass**, **Guitar**, **Piano** and **Other**, a lane under the song with "54 notes", or "128 beats" for the drums, "· 20 on marbles" once marbles play some, and **Mute** and **Solo** | stem, track, layer | Logic shows a split's parts as tracks; "track" is what the marbles run on |
| The notes a part suggests | the part's **notes**, ticks in its lane: faint while free, or in the color of the one marble that plays it; selected, accent yellow; one in the inspector is "Note 12" with "Bass · 0:08.50" and **Part** Bass | Backing (for them) | read-only; they stay the part's whatever marbles play |
| Handing a part's notes over | **Played By** with each marble, **New Marble** and **None**, as for MIDI notes, and 1 to 9 and 0: "Bass plays 12 notes · 4 moved from Marble 1 · 3 skipped, too close to its notes"; None: "Removed 5 notes from Marble 1" | Copy to Marble, Unassign, Backing (for them) | a part's note is one marble's at most, as a MIDI note has one place, so handing it over moves it; None is the marble's own word for no tie |
| A part's notes on a marble of its own | **Give Part a Marble**, on the part's lane menu: all its notes handed to a new marble, "Bass plays 120 notes · 15 skipped, too close to its notes". Given again, the new marble is "Bass 2" and takes them over | Make Marble, Assign Part, New Marble from Part | says what happens, as checking an instrument on the MIDI import sheet does; the part keeps its notes |
| Taking a song's parts away | **Remove Parts**: "Removed 4 parts. Marbles keep their 54 notes." | Unsplit, Merge, Delete Parts | the song stays; only its parts go |
| What splits a recording | **the splitter**, downloaded once per Mac on the first split | Demucs | says what it does; its name is only in the docs |
| A long silence on a marble's row | **Rest**: "Rest · 2.0 s" | gap, silence (as the bar's label) | musicians' word; in a sentence gap and silence read as well, as a long fall's tip "a Curved Rail fills that gap" |
| A note during a rail ride | **Still Riding**: "Melody is still on the Rail at note 14" | | no platform can play it there |
| A named moment of the film, such as the drop | **Marker**: a flag on the ruler with its name, "Marker 3" until renamed; **Add Marker** (M) at the playhead, a drag moves it, a double-click renames it, Delete removes it; added where a song is heard it moves with that song, "Moves with Song.mid" in its tooltip. In Blender a timeline marker of the same name, and its Triggers | Cue, Section, Bookmark, Flag | Blender's, Final Cut's and Logic's markers; a note's onset, a Dot and a Shot are never a marker |
| A range played again while editing | **Repeat Range** (C); a preview, never in the film, but the export sheet's **Range** can export it: **Entire Film** or **Repeat Range · 0:12.00–0:16.00** | Cycle, Loop Playback, region | the Loop button of video editors; Logic bounces the cycle range |
| Hearing the song while dragging the playhead | **Audio Scrubbing**, on by default | Skimming, Scrub | Logic's Scrub, Final Cut's skimming |
| Drawing a part's notes on its lane | **Show Part Notes**, on by default, in the timeline's ⋯ menu and the View menu | Show Ticks, Note Overlay | as the wall's Show Guide Lines |

### Track

| Concept | Word | Not | Why |
| --- | --- | --- | --- |
| The ball | **Marble** | ball, lane | |
| Everything built for the marbles | **Track**: Platform, Rail, Tunnel, Windmill and Bowl | run, course, object, prop, asset | marble-run kits |
| One of them, when the kind doesn't matter | **Track Piece**; after the first mention, piece | object, element, part | |
| The line a marble flies along | **Run**: "Melody's run", and the **Runs** overlay; "path" reads as well in a sentence, as in "Overlaps Melody's path" | trajectory (in the UI) | |
| The piece that plays a note | **Platform** | bar, pad, peg | |
| Other pieces | **Rail**, **Tunnel**, **Windmill** | scenery | each named for what the marble does on it; "scenery" is internal |
| How a Rail gets its paths | **Layout**: **Drawn**, **Curve**, **C**, **Chain** (curved turns one under another), **Switchback** (straight rails one under another) | preset, shape, Style, Switchback as a piece | one Blender curve with several splines |
| The piece that collects a marble | **Bowl**, one per marble; its status reads **Catches**, **Missed**, **Bounces Out** or **Blocked**; the problem reads "Melody misses the Bowl" | Finish, Cup, Chute, catcher, goal | what the marble does: it lands in a bowl |
| The tool that draws a rail or tunnel | **Rail** (B; U draws a tunnel) | Path, spline, Bézier | one word for the piece and its tool, like Figma's pen |
| Where pieces sit | **Wall** | canvas, board, pegboard (except as a skin name) | the 2.5D premise |
| A platform tied to its note | **Plays** Note 3 · C4; dragged past 25 cm the chip reads "Detaches Note 3 · C4", and the notice "Platform 3 no longer plays Note 3 · C4" · Undo | linked, attached, bound, pinned, Moved | Final Cut's connected clip |
| A piece tied to a moment of a marble's run | **Moves With** Marble 1 at 0:03.2 ("Moves with Melody" in the drop chip) | Follows, anchored, parented | says what it does, in the words of a note's tie ("Moves with Song.mid"); Follow is the camera's |
| A piece tied to nothing | link state **None**, its subtitle; it sits in **Track Pieces** ("Pieces no marble plays or moves with; marbles can still hit them"), with **Play a Note…** and **Move with a Marble…** | Free, unlinked, static | a piece always collides; only its link is missing |
| Undoing those ties | **Detach** | unlink, unanchor | one verb for both |
| A piece's size | **Shape** (Length, Thickness, Depth, Arms…); skins follow it | Dimensions, Size, Geometry | Depth is part of it, not of the Hitbox |
| What a marble touches | **Hitbox** | collider, physics shape | Unity's collider; the Skin is the mesh |
| How a piece behaves | **Physics** (Bounce, Brake, Spin) | Advanced, material, restitution | |
| A copy of pieces | **Duplicate** (⌘D); without a free spot nearby the notice ends ", beside the run: no free spot near it"; when every spot breaks notes, "Every spot for a copy of Platform 1 would break 3 notes, so nothing changed" | clone, copy (as the command's name) | Figma and Finder; what it makes is a copy |
| How fast marbles fall | **Gravity**, tooltip "How fast all marbles fall. Lower gives smaller hops and a denser track; notes stay on time."; ⌘K finds it by "marble speed" | Marble Speed, physics scale | what it is |
| What the 2D wall and Film's preview draw over the work | **Overlays**: **Guide Lines**, **Runs**, **Hitboxes**, and in Film **Selection** and **Hitboxes**; the corner's **Overlays** button and its menu, **Show Guide Lines** and so on in menus | Gizmos, Show Colliders, Debug | Blender's viewport Overlays |
| Track's views | **2D**, **3D** (D), **Camera** (**Camera View** in menus) | Wall, Orbit, viewport | Blender's front, free and Camera views |
| Framing the wall | **Zoom to Fit** (⇧1), **Zoom to Selection** (⇧2), **Zoom to 100%** (⌘0) | Fit All, Home, Actual Size | Figma |
| The wall keeping the marble in sight | **Keep in View** (F); in menus and ⌘K **Keep Marble in View** | Follow, Catch Playhead, autoscroll, lock | says what it does; **Follow** is only the camera's **Follow Marbles**, so one word has one meaning |
| When a marble is released | **Release**, in its Timing and as a ring on its row; **Move Release** in Undo; **Move Release Earlier** and **Later** as fixes | Start, Fall, Lead-In | Start had three meanings; the marble is let go, and Release says so |
| Where a marble is released | its **Position**: **X**, **Y**, as a piece's | Start Position, Start X | the marble is a thing on the wall like a piece |
| How Next and Build Entire Track place a marble's pieces | **Build**, closed until opened, its help starting "How Next and Build Entire Track place this marble's pieces.": **Tolerance** (how close a Pattern keeps the marble to its line, 10 cm), **Look Ahead** (notes built on trial past a Pattern, 2), **Variety** (Off, or a seed); **Build Settings** in Undo | Auto Build, Quality, Effort, Quick, Thorough | the one builder behind both verbs; the defaults are what measured best |

### Building

| Concept | Word | Not | Why |
| --- | --- | --- | --- |
| What floats over the wall for a note, notes or a rest | **The bar**: **Where** (◀ 12 / 51 ▶, **8 notes**, **Rest · 2.0 s**), **What** (**Add Platform**, the type) and the status mark, whose popover holds what's wrong, why, **Fix** and **Go to** | build bar, toolbar, HUD | named only in docs; on screen it says only what it holds |
| What the bar would do, on the wall | **Hint**: dashed; nothing changes until it's accepted | preview, suggestion, outline | |
| A note past the built ones | **Build Up to Here**; on the wall a chip, "Note 31 · build up to here" | Skip To, Fill In | it builds what comes before it |
| An action that makes pieces for a range | **Pattern**: **Zigzag** and **Staircase** over notes, **Curved Rail** and **Switchback** on a rest. Switchback is a Pattern there, never a piece type; it makes a Rail with the Switchback layout. A refusal reads **Zigzag doesn't fit at Note 25 of Melody.** and why. A Pattern whose earlier notes have no pieces is **out of order** | Section, template; Array is Decor's | Blender's operators |
| Pieces or Decor kept together | **Group**, with a row in Layers and a block in the strip. A live Pattern's shows its shape (a zigzag line, steps, a C); a plain Group shows a folder, so Flatten visibly changes the icon. **Group Selection** ⌘G, **Ungroup** ⇧⌘G | Collection, cluster | Figma |
| Keeping a Pattern's pieces, or an Array's or Scatter's Decor, and removing what made them | **Flatten** ("Flatten Zigzag", "Flatten Array", ⌥⌘B, in Track and Film); a locked piece or item says "Part of Zigzag." or "Part of Array." with Flatten, and reached inside it its inspector subtitle reads "Part of Zigzag" | Apply, Detach, Bake | |
| A Group's settings | **Width** (platform centers apart in a Zigzag, sideways per note in a Staircase), **Hop Height** (how high the marble hops between platforms, in % of its landing speed it keeps, 30 to 70 %; the agents' `bounce`, 0.3 to 0.7), **Tilt Limit** (40° unless asked, under **Limits**); under Shape **Depth**, or a Curved Rail's **Spread** | Offset, spacing, Bounce | Bounce is a piece's own, under Physics |

### Film

| Concept | Word | Not | Why |
| --- | --- | --- | --- |
| The two workspaces | **Track** ("Track: shapes and timing, in 2D, 3D or Camera") and **Film** ("Film: skins, camera and Text", and export) | Compose, Design, Build, Look | Track is the skeleton; Film is what the viewer sees |
| The film's one set of skins and lights | **Theme**: **Pegboard** (Starter), **Studio** ("Plaster wall, gold platforms and warm studio light"), **Neon**, and a Pack's; it only restyles what is there. A new project wears Pegboard | style, material, look, custom theme | |
| Changes on top of a theme | made on the layer itself, each with its reset; a value not changed reads gray. The Theme row counts them, **Studio · 3 changes**, with Reset. Every theme keeps them, built-in or a Pack's; Reset clears them | Edit Theme, overrides | a theme has nothing to edit |
| Choosing the theme | The Scene's **Theme** row (⌘K **Theme**) opens the same picker as a skin's: every theme as a tile of this film at the playhead; hovering one shows it over Film's preview | Themes browser, Gallery, Looks | Keynote's theme chooser, Final Cut's skimming |
| Keeping a look | **New Pack…** under the Packs list, the agents' `film.newPack`: a Pack of your own on this Mac with the look as a theme of the name given, the film's own skins and Decor, and **Notes for Agents**, its `AGENTS.md`. Notice: "Made My Looks Pack with 1 theme, 2 skins" | Save as Theme, Duplicate Theme, Save Look, Export This Look, Create Library; Readme, Description, Prompt (for the notes) | Figma's "+ New library" |
| Filling a Pack of your own | **＋ This Film's Look** ending its Themes row (the agents' `film.addToPack` with `theme`), **＋ This Film's Skins** and **＋ This Film's Decor** ending Skins and Decor, each listing this film's own items (`items`); on a tile's ⋯ or right-click **Remove from Pack** (`film.removeFromPack`) and a theme's **Rename**. A Pack that isn't yours says "Autumn Pack was imported, so it isn't yours to change. New Pack… makes one that is." | Edit Pack, Add to Library | says where it goes and where from; only a Pack made here changes |
| Sharing a Pack of your own | **Show in Finder** beside its description in Packs: its folder, to send or back up | Export Pack, Share… | Finder already shares a folder |
| A piece's or marble's appearance | **Skin**, named by what it is: **Gold**, **Copper**, **Silver**, **Pegboard**, **Neon**, **Chrome Rail**, **Gold Plate**, **Silver Rail** (Pegboard's: the Bowl's satin silver wires on birch posts), **Wood Rail**, **Glow Rail**, **Frosted Tunnel**, **Gold Windmill**, **Chrome Bowl**, the Christmas Pack's **Gift**, **Candy Rail** and **Green Glass**; hidden ones like **Device** show while a project uses them | asset, mesh, model, Studio Copper | free of themes |
| A marble's skins | **Glass** (Variant **Swirl** or **Cat's-Eye**), **Metal**, **Magic**, **Deep Glass**; the theme's own is **Pearl** or **Deep** | | |
| No skin of its own | **None**: the plain Pegboard shape in its marble's color, plain wood without one | Plain, Default, No Skin | |
| A skin's settings | **Color** (**Skin**, **Marble**, **By Note**; the theme's reads gray), **On Hit** (**None**, **Press**, **Wobble**, **Flash**, **Light Up**; a marble's **None**, **Squash**), **Variant**, and a skin's own such as Gift's **Ribbon Color**; at most about five. The On Hit's settings sit in a sub-panel of its name: **Glow Color** (**Skin**, **Marble**, **Custom**), **Strength** or a Light Up's **Glow**, **Decay**, **Fade In**, **Until** (**End of Film**, **Next Marker**); a skin that always glows has **Glow Color** in the **Glow** sub-panel | Reaction, Tint, Emission, Latch, Duration | the same names on every skin |
| How a library skin takes its platform's size | **Fit**: **Stretch** (fills it) or **Keep Proportions** (evenly, to its smallest size, on the face the marble strikes); never a change, so no reset | Scale Mode, Aspect, Fill | Figma's Scale, Final Cut's Spatial Conform |
| Every body in the same skin | **Select Same Skin** (Edit menu, ⌘K, right-click in Film) | Select Matching, Select Similar | Figma's Select Matching Layers |
| A Group's skin | the Skin row of a selected Pattern or Group in Film: its pieces of that kind wear it, the ones a refit makes too, and a piece given its own keeps it | Group Skin, Pattern Look | Figma's instance property |
| What a skin does on a hit, in prose | **Reaction** (the row reads On Hit) | animation, driver | |
| Back to the theme | the picker's first tile, **Theme: Gold Plate**, or the reset beside a Skin row | Clear Skin, Reset to Theme | |
| The inspector's sections, in this order | **Position**, **Shape**, **Appearance** (the **Skin** row and its properties), then the rest such as **Physics** and **Plays** | Look | Figma's sections |
| Choosing a skin | a floating **picker**, the same panel as Insert; a theme has **Themes** | tile grid in the inspector, drawer | Figma's pickers |
| The layer of the wall | **Wall**: plain Pegboard in Track; **Skin** (None, Plain, Plaster, Pegboard, Grid), its one color, **Color**, in Film, each the theme's until changed | Backdrop, Environment, World | |
| The room around the wall | **Background**, first in the Scene's **Image** in Film: never seen, it tints the fill light and reflections; the theme's until changed. The project keeps it with the Wall's values | Surroundings, World color, Environment | Blender's World color |
| The theme's main light | **Key Light**, in **Lights**, with Side and Height under Position, Color and Strength under Appearance, each section's reset giving back the theme's; it can't be deleted | Sun, main light | film lighting's word |
| The whole frame after the render | **Image**, the Scene's section in Film: **Exposure** (stops on top of the theme's, ±3) and **Bloom** (how much what glows spills light, %); each the theme's until set, and Image's reset gives back Background, Exposure and Bloom | Post, Grade, Color Management, Glare | Blender's Color Management Exposure and its compositor's Bloom; Photoshop's Image › Adjustments |
| A light added | **Light** ("Light 1"), **Add Light** | lamp, sun, fill | "Sun" is Blender's, in tooltips at most |
| Where a light stands | **Side** and **Height**, as % | azimuth, elevation | two plain sliders |
| Lights in the app's look | the ? says "Shows in the Blender preview" | | the app's look draws no light |
| Colors on layers | color wells: **Background**, **Color**, **Glow Color**; an unset well shows the theme's color with its hex in gray and **From Neon** in its tooltip; every well is named for screen readers | override, tint, emission | |
| A layer's color | **Label Color**, from the layer's icon or dot (tooltip **Color**); **Clear Label Color**. One color per object: a marble's label color is its color, everywhere; a piece or Decor shows its label color only on its icon, and takes its look from its skin, a piece under None its marble's color, in Track and under Pegboard skins the toy swatch its marble gives it | Marble Color, Custom | Blender's color tags, Logic's track colors |
| What dresses the film and never collides | **Decor**: one layer per item with **Moves With**, Position, Scale and Rotation side by side, In and Out, no Item choice (swap is delete and insert) | decoration (in the UI), prop, ornament, sticker | |
| Decor that moves with something | **Moves With** (None, Camera, a marble, the piece): "Moves with Platform 3" as its subtitle, its row under that piece or marble in Layers, or under the Camera, one level; a body's own **Decor** panel lists and adds it; it keeps its own size and goes with its body | Follows, Attached, Parent, Child | the words of a piece's tie; Blender's Outliner, Unity's Hierarchy |
| Words in the film | **Text**, a kind of Decor (T), with a **Place**: **On the Wall** (**Size** the letter height in cm, in place of Scale, and Decor's Position and Rotation) or **On the Screen** (**Style**, **Size** in % of the frame, **Plate**); **Color**, In and Out either way. Its words, Place, Size and Color share one **Text** panel; its name is its words, so renaming it rewrites them | Screen Title, Wall Title, wall text, label, sign, overlay, HUD, lower third | one Text, as in Blender; "on the wall or on the screen?" is its Place |
| Decor in Insert | one grid with no title: Starter's **Sphere**, **Ring**, **Cube**, **Particles**, **Burst**, **Color Wash** and **Text** first, then what the other Packs bring, each tile's box naming its Pack | Ornaments, Lights | the app stays general |
| Decor that reacts | An ordinary item's **On Hit** panel, as a skin's: **Reaction** (**None**, **Pulse**), then **Reacts To** (what it moves with, by name, else a marble or a Marker), **Amount** ("+20%") and **Decay**. An effect's panel is named for it: a **Burst**'s **Burst** has **Reacts To** (**All Marbles**, a marble or a Marker), with **Every**, **Count**, **Color**, and **Size** and **Decay** under **Sparks**; a **Color Wash**'s **Color Wash** has **Color**, **Intensity** and **Fade** and is timed by its In and Out. Their % values scrub as Amount does | Section Light, Particles (for sparks), Duration | a Marker is never a section |
| Decor of the frame | **Particles**, its panel holding Color, **Density**, **Size** and **Speed**; snow is one color of it | Snowfall, overlay, effect | |
| Decor repeated in a line | **Array**, live like Track's Patterns: a row in Layers with its shape's icon (a Zigzag's is Track's), its items under it, its own inspector: **Layout** (**Line**, **Zigzag**), the items it repeats in turn, **Count**, **Width** (item centers apart), **Height** (a Zigzag's step to the side), then Position with **Scale** and **Rotation** side by side, as a plain Decor's. **Add › Array ▸ Line, Zigzag** makes a new one, **Make Array** one of the selected Decor; **Flatten** keeps its items in a plain Group | Decor Pattern, Row, Repeat | Blender's Array modifier |
| Filling the free wall | **Scatter**, live as an Array is, with its items, **Density** and **Scatter Again**: **Add › Scatter** (⌘K **Scatter Decor**) makes one of the selected Decor, else of the items last scattered, selected so its inspector shows them | Auto Decorate, Populate, Decor Pattern | Illustrator's and Blender's word |
| Decor over a run | the tip **Overlaps Melody's path** ("Overlaps Melody's and Bass's paths"), with **Move Clear** | Collision, Blocked, Warning | it can't change a note, so it isn't a problem |
| An object added in Blender | its Blender name, origin **Made in Blender**, with **Open in Blender**, In and Out | External, Unmanaged | |
| The Packs every Mac has | **Starter Pack** (Pegboard, the None and wooden skins, the Silver Rail, Glass, the walls, Sphere, Ring, Cube, Particles, Burst and Color Wash; heading **Starter**, where Insert adds Text), **Studio Pack** (the Studio theme, its metal skins, Metal and Deep Glass), **Neon Pack** (the Neon theme, its glowing skins and Magic) and **Christmas Pack** (the skins **Gift**, **Candy Rail** and **Green Glass**, and the Decor **Red Bauble**, **Gold Bauble**, **Gold Snowflake**, **Fairy Light**, **Gift Box**, **Star**): always there, never added or removed | built-in, default, core, Essentials, Not Added | Blender's Essentials library |
| More content | **Pack**, a `.marblepack` file, imported once per Mac for every project: **Import Pack…** (File menu, ⌘K, the foot of Packs). Notice: "Autumn Pack imported: 1 theme, 6 skins. Nothing in your project changed." An imported Pack, read-only, and one made here have **Remove** in Packs, the latter asking "Remove My Looks Pack?" first; one this Mac doesn't have that the project uses reads **Autumn Pack · Not on This Mac**, with **Import…** | bundle, asset pack, Installed, Add Pack, Import from File…, Library, My Library |
| Seeing what Packs hold | **Packs**: the title bar's button beside Blender (Film only, icon, tooltip "Packs") and ⌘K **Packs…** open one window: the Packs on this Mac by name with **New Pack…** under them, and the chosen one's description, **Themes**, **Skins**, **Decor** and **Text**, and on a Pack of your own **Notes for Agents**; every tile the size of a picker's; its foot **Import Pack…** and **Done**. It shows and manages; things are worn and placed where they're used | Library, Package Manager | Figma's Libraries, Ableton's Packs | Ableton's Packs, Blender's asset libraries |
| An item the project uses | kept in the project, its Pack named by its tile's box, or **Not on This Mac** when this Mac lacks the Pack | applied, local | the project keeps what it uses from a Pack |
| What you place on the wall | **Insert** (+, ⇧I), and the menu bar's **Insert** | Add menu, assets, Library tab | Paper's insert, Figma's Assets |
| Adding a layer | the **+** beside each **Layers** heading and atop the timeline's column, one Add menu filtered to the workspace and place (`add-menu.ts`): Song…, Marble and the pieces, Decor…, Array ▸ (Line, Zigzag), Scatter, Text, Light, Shot; the menu bar's **Insert** lists the same | Add Track | Blender's ⇧A, Logic's + above its tracks |
| Where a Text on the screen sits | **Style**: **Caption**, **Song Name**, **End Card** | Wall Title, position | a video editor's title presets |
| When something shows or starts | **In** and **Out** (Decor, a Text, an object made in Blender) and a Shot's **Time**, as m:ss.cc; from the field's anchor menu **Time**, **Note at Playhead** or a **Marker**, then read "At Drop + 0.20 s" under the field | start/end, keyframes, duration | Final Cut's In and Out and connected clips; Blender's and Logic's markers |
| A camera change at a time | **Shot**, with a **Framing** (Wide, Normal, Push In, Close-Up, or **Custom** when its **Distance** is its own) and a **Hold** in seconds (**To Next Shot** at 0) | marker, keyframe, length, Preset, Zoom | film language |
| The camera's angles and following | the Camera's **Follow** panel: **Follow Marbles**, **Distance**, **Turn**, **Tilt** (never Pitch, which is a note), **Sway** (0 % keeps the wall upright) | Pitch, Lead, Automatic, Manual, wobble | |
| The shape of the film | **Format**: 9:16 Portrait, 1:1 Square, 4:5 Portrait, 16:9 Landscape | Frame, Aspect, Resolution | Blender's Output › Format |
| The output | **Film**; **Export Film…** | render, video, encode | "render" only in progress text |
| Render quality | **Draft** and **Final**, with "Draft · 720p", "Final · 1080p" | Eevee, samples | Blender names only in tooltips |
| The preview | Blender's look, rendered in the background. Film's **shading** switch in the canvas corner, in Blender's words: **Rendered**, on by default, shows it; **Solid** shows only the app's look and renders nothing (View › Rendered Preview toggles the same); the ruler's **render bar** says "Rendered in Blender" and "Rendering in Blender…" | cache, proxy frames | Final Cut's render bar |
| The in-app stand-in | **the app's look** (Track's) through the film's camera until Blender's frames are there, and all of Film in Solid | Draft Preview (Draft is only an export quality), proxy, fallback, mock | the app's look and Blender's look, never a third |
| Where the film opens | **0:00** on the timeline, always | Starts, Trim, Lead-In, Offset | a film is its timeline |
| How long a film is | minutes and seconds ("0:35"), never frames except in render progress; **Fit to Song** | frames, Length row | Logic's end marker |
| Where an exported film goes | **In the Project**, or the folder chosen with Choose… | Renders folder | Show in Finder finds it |
| Blender | **Blender**: the title bar button; states **Ready**, **Starting**, **Rendering Preview**, **Not Installed**, **Error** in its tooltip; menu Open in Blender, Restart Blender, Show Blender Log, Install Blender… | worker, bridge, mailbox, Edit in Blender | |
| A Pack skin of the project's own | **Make a Copy** (the inspector header's ⋯, a body's right-click, ⌘K **Make a Copy of Skin**): "Gold Plate Copy" under **This Project**. Notice: "Made Gold Plate Copy, this project's own skin. Studio updates no longer reach it." Open in Blender on a Pack skin asks "Make a copy of Gold Plate to open in Blender?" with **Make a Copy** | Detach, Unpack, Make Local, Duplicate Skin, Edit Contents | Final Cut's "Open a copy in Motion", Finder's "Copy" |
| The agent's Blender script | `agent/scene.py`, its collection **Made by Agent** | add-on, plugin, macro | a file in the agent folder |
| The film's timing in Blender | **Triggers**: keyed custom properties on each holder and the Scene, such as `Hit · since` and `Marker · Drop · on`, rewritten on every sync for drivers to read | events, signals, `mm_hit` | Blender's own custom properties and drivers |
| The film in Blender's Outliner | a **MidiMarble** collection with a collection per layer, in Layers' words: **Track** (a Group's or Pattern's pieces in a collection of its name), **Marbles** (with **Struck Notes**, a point per struck note), **Decor**, **Text**, **Camera**, **Studio**; beside it **Made by Agent** and, hidden, **Removed in MidiMarble** | managed, detached, Events (as collection or object names) | Blender's Outliner and Unity's Hierarchy show a scene the way Layers does |
| Changed in Blender | **Changed in Blender** ("Changed in Blender · moved") with **Discard Blender Changes**; the camera's notice says "changed in Blender" too, and turning **Follow Marbles** on gives it back. **Detach** stays Track's untie | unlinked, taken over, Detached, Edited in Blender, Regenerate Camera | one wording for pieces and the camera; says what the button throws away |

### Window and agents

| Concept | Word | Not | Why |
| --- | --- | --- | --- |
| A thing with its own row | **Layer** (Layers) | track, lane, channel | Blender's Outliner and dope sheet hold the same objects under one word |
| Inspector with nothing selected | **Scene**: Theme and **Format**, then **Image** (Background, Exposure, Bloom), folded until opened, in Film; **Gravity** under **Physics** in Track | World, Settings, Document | |
| Settings most people never need | a **sub-panel** at a section's end named by its domain, such as **Edges**, **Gauge**, **Limits** or **Song Tie**, closed until opened and remembered | Advanced, expert, more, details | Blender's sub-panels (Transform › Delta Transform) |
| A person's edit, and the way back | **Undo Move Platform**, **Undo Tilt**; **Revert to Opened…** | Undo Edit, Restore, Reset | Logic's named steps |
| An edit an agent made | **Agent: Place Platform** | AI, bot, MCP step | who did it and what |
| The agent | **Agent**: the person's own app, by name in the Agent menu | AI, assistant, bot | |
| Connecting an agent app | **Connect Claude Code**, **Connect ChatGPT and Codex** (one row, one shared config), reading **Disconnect …** while connected; success "Connected. Start a new session in Claude Code." | Install, Set Up, Pair, Add Server | |
| The command for any other app | **Copy Command for Other Apps** | Copy Config, Manual Setup | |
| The connection | **Enable MCP**, off state **MCP is off**, **Show Agent Folder**. MCP is named nowhere else but the copied command's notice | server, integration | |
| Who is connected | **Claude Code connected**, **Claude Code and Codex connected**, **No agent connected** | client, session, online | |
| An agent at work | **Agent · Placing Platform 12** with **Stop**; the button reads **Working**; after Stop **Agent · Stopping** | AI is thinking, running tool | like a collaborator's name in a shared file |
| Ending an agent's work | **Stop**; what it did stays | Cancel, Abort | |
| Images and words for a film's look | **References**, no UI; `agent.setReferences` | moodboard, inspiration | art directors' word |

## Timing statuses

One status per note, as the status mark in the bar, the inspector header, Layers and the timeline summary, and on the marble's row. Two tiers, like Xcode's errors and warnings: a **Problem**, red with !, breaks a note or the film (Early or Late, Missed, Blocked, Rolls, Can't Reach, Struck Twice, a marble out of frame); a **tip**, Xcode's amber triangle, can be ignored (a long free fall, Decor over a run). Amber means only a tip. Color is never the only signal.

| Status | When | Tooltip |
| --- | --- | --- |
| **On Time** | within 5 ms of the note | "Marble 1 hits C4 on time" |
| **12 ms Early** / **12 ms Late** | 5 to 20 ms off; a count covering both says **Early or Late** | "Lands 12 ms after the note" |
| **Missed** | the marble doesn't reach the platform | "Marble 1 passes Platform 3 without touching it" |
| **Blocked** | the marble's own run already passes through the platform's spot earlier | "Melody already passes through this spot earlier in its run" |
| **Rolls** | the marble rolls to a stop on the platform, as Rolls (Fix) is a marble that rolls along it | "Marble 1 rolls to a stop on Platform 3 instead of striking it" |
| **Waiting** | its platform waits behind the note an edit broke; no problem of its own | "Platform 12 waits where it was until the first note that needs attention is fixed" |
| **Open** | no platform yet | "No platform plays this note yet" |
| **Can't Reach** | open, and no platform can play it: before the release or too soon after it for the marble to fall its diameter and reach strike speed, after the marble fell out of the run, or while it lies still; never while an earlier note of the marble is still Open. The popover says which, and the fix | "Marble 1 can't reach a platform by 0:01.00: the note comes too soon after the marble's release", "Marble 1 has fallen off the track by 0:06.00" |

A rail ridden as it should be isn't a status: its subtitle says "Before Note 4 · rides 0.6 s", with no mark in the inspector, and the bar's mark there is green. A rail that goes wrong shows its mark.

Can't Reach is drawn hollow with a red dashed outline and is a Problem; its problem reads "Melody can't reach Note 2". Its fixes: **Move Release Earlier** (a note too soon: the release moves 0.5 s before the note, never before the song starts), **Move Release Later** (a marble fallen off before its first note), **Move Note Later** (a tapped note whose release can't move earlier) and **Make Backing**. A fix that doesn't help isn't offered. Make Backing needs a song; without one **Delete Note** takes its place.

**The note summary** in the timeline header reads from the same problem list as the export sheet, Layers and the Camera row, like Xcode's count of errors and warnings, in two tiers: **Problems**, which break a note or the film, and **tips**, which can be ignored. "12 built · all on time", "107 of 111 on time · 6 problems" (every Problem once, a note's or any other; never "all on time" beside a problem), tips last ("12 built · all on time · 1 tip"), "Nothing built yet" before the first piece.

The export sheet reads the same: "107 of 111 notes on time · 6 problems". It counts built notes, so open ones never read as failures. It reads **Checking…** until the run for the latest edit arrives and while Build Entire Track or Fix works, never a stale count.

A click goes to the first note that needs attention, else the first other problem (**Show First Problem**), and opens the bar's popover there; its menu lists every problem in time order, then the **Tips**, then **Fix**, and **Fit to Song** where the length no longer fits. Tips alone have the same chevron and menu. The summary's tips are the problem list's, a long fall's as much as a piece's, so its count is the export sheet's less the open notes.

## Fix

Fix sits next to the problem.

| Action | Where | Meaning |
| --- | --- | --- |
| **Undo** | every notice that reports an edit, like Mail's and Finder's toasts | takes back that edit while it is still the latest |
| **Fix** | A, the bar's popover, the Track menu, ⌘K, the inspector's status mark's popover. Never in a notice: an edit that breaks notes pulses the bar's mark and the summary's | with a piece selected, that piece; otherwise the whole run, in one undo step. Its notice says what it did: "Fixed 37 notes · placed 13 platforms again · moved the release · 108 of 108 notes on time", or why nothing changed: "Fix would leave 159 problems, where there are now 6, so nothing changed." A label never names the fix beforehand |
| **Struck Twice** (**Struck 3 Times** and on), **Rolls**, **Back on Rail**, **Touching**, **Passes Through** | the status mark and the Layers badge of the piece | Fix tries a shorter length, a strike further along, a small turn, then placing again, each kept only when it clears the piece and breaks no note; when a change moves later notes its notice offers **Rebuild From Here** |
| **Rebuild From Here** | the Track menu, a note's or piece's menu, ⌘K | keeps everything up to that note and builds the rest again with Build Entire Track, in one undo step: "Rebuilt after Note 12 of Melody: 51 of 51 notes on time, 40 pieces." |
| **Stop** | Fix's progress notice | keeps the notes fixed so far |

A dropped platform that can't reach its spot says so in the chip, **Stays: the marble leaves Rail 2 here**, and its notice names what to move. A fix that changes your tilt names it: "Platform 8 went from 22.9° to 40°. The marble is back on its run".

## Assists

| Action | Shortcut | Meaning |
| --- | --- | --- |
| **Add Platform** | the bar's dropdown on an open note | places a platform tilted so the marble lands on time; a rest offers **Add Curved Rail** and **Add Switchback** the same way |
| **Next** | N, the bar's ↩ | Build Entire Track's next step at the note or rest, named only by what it places (**Add Platform**, **Add Zigzag · 6 notes**, **Add Curved Rail**), and moves on to the next open note after it. Until Build has chosen it reads **Checking…** with a spinner, never a guess. It never touches what's behind: where only changing earlier pieces reaches the note it reads **Nothing Fits**, places nothing, and its popover says "Nothing reaches this note without changing the pieces before it." with **Go to Platform 15**. An agent uses `build.propose` without a kind and `build.accept` |
| **Build Entire Track** | ⇧N | builds every open note, starting each marble on a short Rail and ending it in a Bowl. "Building track · 42 of 115 notes · about 40 s left" with Stop, then "Built the track: 115 of 115 notes on time, 129 pieces." or "Built what fits: …" |
| **Flip** | M, on the last platform built | the platform's tilt mirrored, as a hint to accept |
| **Add Bowl** | Insert's Bowl tile while a marble that plays last has none, the Track menu, ⌘K | places a Bowl that catches the marble, breaks no note and touches nothing else |

## Piece settings

Fields name what a piece looks like or does, not how it is built. A half-width field carries the short name; the tooltip says the rest.

| Piece | Field | Means | Not |
| --- | --- | --- | --- |
| Platform | **Lands At** | where along it the marble lands, in % | Hit Point, contact |
| Note | **Velocity** | how hard the note plays, in % | Vel |
| Windmill | **Arms**, **Arm Length**, **Arm Width** | how many arms, how long and wide | Blades, Thick |
| Windmill | **Center Size** | the round center the arms turn on | Hub |
| Windmill | **Brake** | how quickly the spin slows | Friction, damping |
| Windmill | **Spin** | spinning on its own; 0 turns only when pushed | Motor |
| Rail (Switchback, Chain) | **Turns**, **Width**, **Drop** | how many turns, how wide, the height between them | Legs, Runs |
| Rail (Switchback) | **Turn Gap**, **Turn Curve** | the gap the marble drops through, how round the turns are | Open, Bend |
| Rail (Switchback) | **Guard** | the raised side that catches the marble | Lip |
| Rail (Chain, C) | **Curve**, **Lip** | each turn's radius and how far it comes round, in degrees | Arc, Sweep |
| Rail | **Thickness**, **Spread** | how thick the rails are and how far apart | Wire, Spacing |
| Tunnel | **Wall**, **Room**, **Mouth** | wall thickness, room around the marble, mouth width | bore |
| Bowl | **Size**, **Thickness** | the curve that catches the marble, the rails' thickness; it always stands upright, so no Angle | radius |

What gives a piece its look stays on top of Shape; its fine values sit in sub-panels at the section's end, closed until opened: **Edges** (a Platform's or Bowl's Thickness), **Turn Shape** (Turn Gap, Guard and Turn Curve; Curve and Lip), **Gauge** (a Rail's Thickness and Spread), **Walls** (a Tunnel's Wall, Room and Mouth) and **Proportions** (a Windmill's Arm Width, Center Size and Depth).

## Layers

**Layers**, in this order in both tabs and in the timeline where a row exists: Scene, Camera (with its shots), Wall, Song, Marbles (each with its pieces), Track Pieces, then in Film Lights, Decor. A group with nothing in it has no row. The marbles, and in Film Decor, are closed until opened or something in them is selected.

- The **Song** row exists only while the project has a song file or Backing notes. It reads **Song** with the file as subtitle ("jingle-bells.mid · 120 BPM", "take.wav · 0:35"); with several songs each leads with its file's name; without a file "Backing · 12 notes". Notices about the file name it.
- A marble's row shows its name and note count; it never expands.
- A note belongs to one place, a marble or Backing, and a platform goes with its note. Handed to Backing the platform is removed, with a notice and Undo, as one tied to nothing would stand in every marble's way.

**Inspector headers:** the name, then a subtitle of one short line: the type or the tie, never an explanation or a state such as "Changed from Studio". "Platform 3" with its tie as the subtitle, "Plays C4 · 0:03.2", "Moves with Marble 1 at 0:03.2" or "None", and the status mark on the right; the Wall with its Skin ("Plain Pegboard" in Track), the Key Light "Light"; a Decor what it moves with, "Moves with Platform 3", else its kind, "Burst", or **Decor** when its name already says it, never its Pack or a fact that can't change; a Text its place, "Text on the Screen".

## Capitalization and punctuation

- **Title Case** for buttons, menu titles and items, tabs, segmented controls, window and sheet titles, inspector section titles, layer names and statuses: "Export Film…", "Add Platform", "On Time"
- **Sentence case** for tooltips, hints, empty-state lines, alerts, progress and errors: "Play the song (Space)"
- **Counts are plain words**, "4 notes", in the bar, headers, timeline and progress, and after a · in a label: "Add Zigzag · 4 notes". A button whose count is its object keeps Title Case: "Undo Delete 2 Platforms", "Add 193 Suggested Notes"
- No period on labels, tooltips or one-line hints; periods only in multi-sentence text
- An ellipsis (…, one character) only when the action asks for more before it runs: "Import Song…". None when it runs at once: "Add Marble". A label follows its host: New Project… in the desktop app, New Project in the browser
- A pop-up's options show their key at the trailing edge ("Marble 1  1"), never "(1)" in the label
- Numbers with units and a space: "12 ms", "0:03.2", "120 BPM", "9 cm"; times as minutes and seconds, never frames
- Sharps as ♯ in display ("F♯4"); typing accepts "F#4" and "Gb4"

## Tone

- Plain words a beginner knows; a music or film word gets a tooltip the first time it appears (BPM, bar, velocity, shot)
- Verbs first on buttons. Never "OK" or "Yes" in a confirmation; repeat the action: "Delete Marble 2"
- No "we", no "please", no "oops", no exclamation marks
- Name the thing: "Rail 2 is in the way", not "An object is blocking"
- A reason says what goes wrong, never the builder's seconds, degrees or centimeters: "The rail ends too early for Note 12", not "The rail lets go 0.70 s early"; "Steeper than its Tilt Limit", not "The 0.25 s hop needs more than 40° of tilt" (`plainWords` in `track/bar.ts`)
- Errors say what happened and what to do, next to the problem: "This file isn't a MIDI file or a recording. Choose a .mid, .wav, .mp3 or .m4a file." A file goes by its name, not its path. What a parser or the system said is behind **Details**
- Explanations live behind the ? (HelpTip), never as gray prose under a control

## Patterns

| Kind | Pattern | Examples |
| --- | --- | --- |
| Button | Verb + object | Add Marble, Import Song…, Export Film…, Detach, Fix |
| Toggle | State noun | Snap, Keep in View, Audio Scrubbing, Mute, Solo, Repeat |
| Tooltip | What it does + shortcut | "Add the platform for the next open note (N)" |
| Empty state | What is missing, one line, plus the action | "No song yet" · Import Song… |
| Error | What happened. What to do. | "Blender isn't installed. Install Blender 5.0 or later to preview and export films.", "This project can't be opened: film.theme should be an object. The file doesn't match this version of MidiMarble." |
| Progress | Shown once, in the notice: what, how far, how long. "How far" counts against a total fixed at the start; "how long" appears once the rate is steady and counts down like Finder's copy, never rising or jumping | "Exporting film · frame 120 of 600 · about 3 min left", "Fitting Staircase · 40% · about 20 s left" |
| Notice | At the bottom center of the canvas, above the bar when it shows, in both workspaces. What happened in one line (two at most), then its actions, the default first. Longer text goes behind **Details**, like Figma's notifications. One with a fix or Details stays until used, closed or the next edit; one with only Undo times out | "6 platforms removed: Backing needs no platform" · Fix · Undo; "Copper applied to 1 platform. It keeps Copper's color with Color by Note" |
| Unreachable note | What happened. What to do, naming the fixes. | "Note 1 is too soon for Marble 1. Move its release earlier or make it Backing." |
| Fix result | What it fixed and changed, then how the run stands as the summary says it, and what it added | "Fixed 37 notes · placed 13 platforms again · moved Windmill 1 · 108 of 108 notes on time · 1 new problem: Rail 1 of Melody is Blocked" |
| Problem | The thing, then its state; a note by its number on its marble; distances in cm. A note a piece tied to nothing broke says so first: "Melody hits Platform 132 at 0:03.30." | "Note 12 of Melody is Blocked", "Bass out of frame from 0:09.03 for 9 notes", in a list with a time column "Bass out of frame for 9 notes", with "Out of frame for 4.6 s while it plays, until 0:13.67. The camera follows Melody there.", "Bass hits Rail 6 of Melody", "Melody strikes Platform 12 twice" (three times and on in words, up to ten), "Melody rolls on Platform 12", "Melody bounces back onto Rail 4", "Platform 12 touches Platform 13" with "0.8 cm apart on the wall, where skins reach below the hitbox." |
| Confirmation | Question naming the thing + the action as the button | "Delete Song.mid and its 12 Backing notes?" · Delete · Cancel |

## Progressive disclosure

- The selection decides what the inspector shows; nothing selected shows the Scene
- ⌘K finds layers and settings by name and everyday word (wall: warm; Camera: closer, sway; Format: aspect, portrait; Song: solo; Particles: snow)
- Technical controls sit in a section's sub-panels, named by their domain, which remember their state; technical names (Eevee, samples, focal length, restitution) appear only in tooltips or in a sub-panel
- No Beginner or Expert mode; the same features in the same places, density grows on demand
- Failing notes are always visible, whatever is collapsed
