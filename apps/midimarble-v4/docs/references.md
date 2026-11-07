# References

What the app must be able to produce. Reference media stays outside the repository; paths below are local.

## Reference short

Source: `~/Downloads/Legendary-Meme-Songs-SnapYT.App.mp4` from [@virtual3dworld_1000](https://www.youtube.com/@virtual3dworld_1000/shorts). 360×640, 30 fps, 56 seconds.

**Structure**

- One continuous shot without cuts
- A medley of six songs, each about 8 to 14 seconds. Each song is a section with its own piece skins: gold bars with chrome devices, copper bars, dark gray housings with white keys, silver bars and dark knobs with glowing red tops.
- The song title appears as screen-fixed text at the start of each section, with a channel watermark
- A short curved wire rail joins each section to the next
- The run ends in a catch: the marble drops into a curved cage of four chrome wires, posted to the wall with ball ends, and the film ends with it in frame

**Track**

- One blue glass marble, roughly a third of a bar's length
- Pieces form two parallel diagonal columns and the marble zigzags between them. Columns often use different skins of one section's set.
- Pieces in a column are evenly spaced, the same size and at the same angle, so the rhythm is visible
- Bars stand about 15 cm out from the wall and read long into the depth, as chunky plates seen from above
- Pieces react on hits: keys press, red tops glow

**Timing.** 3.7 to 4.4 audio onsets per second with a median gap of about 240 ms. Hits follow a subset, so a run needs reliable hits at 250 to 500 ms and occasional passages near the 180 ms minimum.

**Camera.** Close through a wide lens, about 30 mm and 20 marble diameters away, tilted about 31° from the wall normal. Bars fan out from a point about a frame width from the center, with an angle spread of 22° in the frame. Travels continuously, marble slightly above the frame's center, and hardly rolls, about 0.4° per second. No hard moves.

**Look.** Pale lavender-gray wall with subtle texture, one soft sun from the upper right, mostly frontal, so each piece throws a short soft shadow to its lower left; dark metal with thin bright edges, a clear marble. Measured on the film: wall L* 57, a 6, b -10, 6 L* across the frame; gold L* 41, chroma 33; 1 % of piece area over L* 80; marble L* 33, chroma 42. Brass's defaults aim at these.

**Pieces.** A gold piece is a thin plate, curled up at the end toward the camera, riding a dark chassis with a wheel at each corner and a chrome bumper; the second skin of a section is a chrome device with a ball housing and hazard ribs. Brass's plain bars (Gold, Copper, Silver, Dark) are built this way, as a sheet on a chassis (`sheet_bar_spec`), one body from the wall out. Its marble is Deep Glass (`deep_glass_marble_material`): the marble's hue made deep to the reference's L* 33 under a clear coat, with a lighter swirl, light gathered low in the ball and the painted window on top. Nearly clear glass took the wall's lightness and read pale next to the reference's deep blue hero. New projects wear Brass. Measured with the study's segmentation on four matching frames of Reference 20, reference first: wall L* 58 and 59, gold L* 37 and 36, gold chroma 29 and 31, piece area over L* 80 1.7 % and 0 %, wall beside pieces −4 and −5 L*. The reference mixes two skins per section, one per column, and changes the set every 6 to 14 s: a live Zigzag's second column wears its first column's partner skin (`partner` in `skin_catalog.json`: Gold and Copper with Chrome Device, Silver with Dark Housing), so one skin per section gives the pair.

## Second reference: pitch-colored tubes

A frame from @marvinblend, "Internet Classics", Boomwhackers section. Not stored in the repository.

- Two marbles share one frame, each with a dense column, so two marbles side by side are a legitimate format
- Tubes about 15 to 20 % of the frame width, marbles about 5 %
- Tubes are colored by note, so pitch is visible
- Tubes point into depth at varied angles on wire brackets, adding depth without changing the contact surface
- Titles are a screen overlay, not wall text

## Targets

1. **Reference short:** recreated through the app as the last step. Use an original or public-domain melody for anything committed or shared. The reference audio may be used locally to compare timing density.
2. **Jingle Bells:** the whole refrain, 115 hits on two marbles, from `fixtures/jingle-bells.mid`

A target passes when every hit lands within 20 ms of its note, the film renders without manual Blender edits, and a side-by-side review shows comparable structure and polish.

## What good tracks do

Measured from the reference short and an earlier Jingle Bells film, with both channels' shorts viewed by eye; method in `.local/track-study.md`. L is the bar length in the image, W the frame width, d the marble diameter. Targets are image-space, and starting ranges rather than limits. They inform Patterns and tests; none is a rule in the app.

1. Close, wide camera: bars' vanishing point about 1.0 W from the center, bar angle spread about 22°
2. Bar 20 to 27 % W, marble 6 to 8 % W, marble about 0.33 of a bar
3. Same-column step 0.8 to 1.0 L, drop per hit 0.4 to 0.6 L
4. Straight columns within a phrase: same-column sideways shift at most 0.2 L median, 0.7 L at p90; drift over 8 hits at most 1 L
5. Column centers 1.0 to 1.2 L apart, inner ends 0 to 0.25 L apart, strikes on the inner third
6. A repeated phrase repeats its shape: tilt correlation at the phrase lag at least 0.8. Blocks of 3 to 5 parallel pieces, with a jog of 0.5 to 1 L only at phrase boundaries
7. About ±10° of tilt, opposite between columns, same-column tilt within ±3° on at least 80 % of neighbors
8. Almost no roll, heading changes between sections, marble at x 0.3 to 0.65 and y 0.35 to 0.53 from the top
9. A new skin set every 6 to 14 s, one skin per column; a screen-fixed title for about 2 s, starting 1 to 2 s before the rail
10. Gaps of 0.55 s or more (about 8 % of hits) bridged by one thin curve of 1.4 to 1.9 L, at section changes first
11. One strike per piece: 0 double bounces in 161 hops. In flight the marble may pass within 0.1 to 0.5 d of a neighbor in the image, without touching
12. Played pieces change state and stay changed; decor stays large, sparse and beside the columns

## The default camera and bars that read as plates

The main finding on the look. The reference fans its bars out, shows their tops and gives every piece depth. It takes four things together, none of them physics:

- **A wide lens, close.** 30 mm at 48 cm, Tilt 0.54 rad. A marble spans the same share of the frame as through a long lens further away, but the bars' vanishing point sits just beside the frame.
- **A view from above and to the left.** Turn 225°. Bars show their tops and point back to the vanishing point as chunky plates, as in the reference. From the side, Turn 90°, they showed their thin long sides and read as long thin shapes, more so with near-level bars.
- **A leaning frame.** The reference's columns run from the upper left to the lower right, about 26° from upright, and its roll hardly changes over time. A constant 30° lean of the camera's up direction, about 25° in the image from above, reproduces it on a run straight down the wall; Sway 0 keeps the wall upright. The lean follows twice the Turn (`lean_roll`), so side views stand upright and the mirrored Turn, 135°, leans the other way. A steeper lean sends the run out of the frame's narrow sides: pieces framed on the recreation go 8.7, 9.2, 9.5 and 9.8 at a 45°, 35°, 30° and 25° lean.
- **Bars as one body.** Platforms are 3 cm along the wall and 15 cm deep, one body from the wall out. Past 15 cm a Depth keeps the bar's size and stands it out on a post. A 9 cm slab on a 6 cm post read as a long thin shape from above. Hops, columns and the canvas's fit stay spaced by `PLACEMENT_LENGTH`, 9 cm, since spacing by 3 cm stopped repeated Next at 4 of 16 hits on a 0.25 s run.

Measured on the reference's own 58 hits rebuilt as Zigzags at Gravity 0.35 (`.local/recreation-4/`), on Eevee stills at ten moments matched to the reference's, with the study's segmentation, and by counting pieces whose centers the baked camera frames every third of a second:

| | Turn 90°, 9 cm bodies, clear marble | Today | Reference |
| --- | --- | --- | --- |
| Blobs per frame | 9.9 | 8.6 | 12.9 |
| Coverage | 8.8 % | 11.3 % | 13.1 % |
| Marble in frame width | 6.7 % by eye | 7.2 % | 7.1 % |
| Pieces framed, mean | 8.6 | 9.5 | |

Today's bodies overlap in the view from above, so pieces merge into fewer blobs while covering more of the frame. The rest of the gap is spacing: the same-column step on that build is 1.16 to 1.36 L against the reference's 0.8 to 1.0 L, as the Zigzags that play its 0.25 s hits need Gravity 0.35. A Zigzag aims for half a bar of fall per note, about 1 L a step (Measured limits). The camera can't close it without giving up the hero: at 52 cm it frames 10.4 pieces, at a 6.5 % marble.

Physics stays out of it:

- Depth is visual. Colliders keep a fixed 4.5 cm (`COLLIDER_DEPTH`), since at 9 cm colliders Jingle Bells missed 53 of 115 hits by Rapier's rounding alone.
- The marble is drawn at half the median platform Depth (`pathDepth`), a look only. Rails, the Bowl and Windmills run at that depth on posts to the wall.
- Touching is measured only in the wall plane. Bars may lie over each other in the film's view, as in the reference.
- Themes use f/32, so the frame's ends stay sharp.

## Measured limits

**Density needs gravity and short hops.** The drop per hit is (1 − e) / (1 + e) · gT² / 2. Gravity 0.25 is the default, with a bounce per bar that aims at the pace's drop. Hops stay spaced for a 9 cm bar (`PLACEMENT_LENGTH`): 3.5 and 6 cm hops, or a shorter drop to stay under the bar just left, frame no more bars and make the run fall apart under a 0.17° edit. Frames every third of a second over 19 s, by the study's measure:

| | Blobs per frame | At most 6 blobs | Cut by the edge | Coverage |
|---|---|---|---|---|
| Reference | 13.3 | 0 % | 3.4 | 14.1 % |
| `reference-20` rebuilt at Gravity 0.25 | 10.9 | 0 % | 2.0 | 8.6 % |
| The fixture as stored, Gravity 0.5 | 6.9 | 33 % | 1.2 | 4.7 % |
| Jingle Bells, Gravity 0.25 | 15.8 | 0 % | 3.4 | 7.0 % |

Jingle Bells' count includes two marbles' columns and its Rails. Bars in frame on `reference-20` go 6.1, 8.4, 9.2, 10.2 at Gravity 0.5, 0.35, 0.3, 0.25. Build Track leaves every hit of every fixture on time at 0.25; at 0.2 `reference-20` loses one of 48. Patterns refuse more at low Gravity: their table is below.

**Bounce.** Above e ≈ 0.71 a marble rises past the previous piece of the other column. The default is 0.65. A roll is a rise under 0.5 marble radii along the normal within 0.1 s: dead bars reach 0.11 to 0.19 radii, real bounces 0.71 and up.

**Tight columns don't fit our rhythm.** A hop under about 1.4 L at half gravity and half-second notes gets stuck on restrikes. The reference's 0.25 s rhythm is half our 0.5 s, and hop height goes with its square, so this probably closes with faster notes or less gravity, not with placement.

**Marbles side by side.** `MARBLE_SPACING` stays 0.26 m. Rebuilds at 0.16 to 0.22 m gave no clean build that frames closer, as built marbles stay 0.26 to 0.29 m apart at every spacing. Closer two-marble films need bands that interleave by design.

**How often Patterns fit,** from `scripts/pattern-measure.ts --gravity <g>`: each Pattern on 638 real ranges of the eight fixtures, of 2 to 16 hits at a song's start, middle and end, and its longest silences, with no Width asked. A fit counts only if the app applies it and the result is measured too: its hits on time, no hit that was on time off time, no new Problems. None of the 638 left a track worse at any Gravity.

| | Gravity 0.25 | Jingle Bells | Gravity 0.35 | Jingle Bells | Fixtures' own, mostly 0.5 | Jingle Bells |
| --- | --- | --- | --- | --- | --- | --- |
| Zigzag, no pieces | 137/144 | 39/42 | 141/144 | 39/42 | 139/144 | 37/42 |
| Staircase, no pieces | 111/144 | 25/42 | 119/144 | 26/42 | 121/144 | 26/42 |
| Curved Rail, no pieces | 31/31 | 14/14 | 23/31 | 8/14 | 28/31 | 14/14 |
| Zigzag, after Build Track | 112/144 | 20/42 | 132/144 | 31/42 | 132/144 | 30/42 |
| Staircase, after Build Track | 84/144 | 10/42 | 102/144 | 13/42 | 106/144 | 11/42 |
| Curved Rail, after Build Track | 18/31 | 8/14 | 16/31 | 8/14 | 15/31 | 9/14 |

Bars in frame on Build Track's result, `reference-20` and Jingle Bells: 10.2 and 16.0 at 0.25, 8.4 and 12.9 at 0.35. After Build Track at 0.25, most refusals say a later bar would be struck twice, and on Jingle Bells 15 of 26 name one bar that the build leaves barely clear. Fast rhythm is the other limit: even hits 0.25 s apart at 0.25 play 4 of 16 at Width 10 cm and 16 of 16 at 8 cm, while the reference's uneven 58 hits play 17 at 10 cm, 15 at 8 cm, and all at 0.35.

A Staircase on Jingle Bells is the weak one: going one way across a band 26 cm wide runs into the other marble's pieces, or its bars, which is what most of its refusals say. A Curved Rail after Build Track fails mostly at a note it changes the arrival of: it replaces a bounce, so what follows is struck differently. A rail already there stays and counts as a fit. A check on built Jingle Bells takes about 2 s to say yes and about 7 s to say no.

**Patterns and tilt,** on the reference's hit times:

| Gravity, Width, Bounce | On time | Median tilt | Gap falls |
| --- | --- | --- | --- |
| 0.5, 14 cm, 0.5 | 58/58 | 29° | 5, 11, 8 cm |
| 0.5, 14 cm, 0.65 | 55/58 | 28° | 17, 10, 10 cm |
| 0.5, 14 cm, 0.35 | 58/58 | 27° | 5, 13, 9 cm |
| 1, 14 cm, 0.5 | 58/58 | 16° | 30, 11, 12 cm |
| 1, 11 cm, 0.5 | 58/58 | 13° | 56, 11, 10 cm |

Bounce doesn't lower tilt; Gravity does. Build Track on the same hits falls 35, 81 and 303 cm in those gaps.

**Dense and flat together aren't reachable in straight columns.** At a bar, the marble's velocity turns from one column's way to the other's, so the bar's normal lies along that change: tan(tilt) ≈ 2s / (gT²), with s how far it crosses in a hop of T seconds, whatever the Bounce or the drop. With 3 cm bars s is Width less about 1.5 cm, so 10° at Width 10 cm takes gT² ≈ 1 m: Gravity 0.6 at 0.4 s notes, 1.6 at the reference's 0.25 s. A small drop at that gravity needs a bounce near 0.8, and then the marble comes into its column too high and strikes the bar two notes above, which hangs over its landing: the fits keep the bounce at about 0.65. Measured on `reference-20`'s 0.4 s notes, 8 to 24 notes, Zigzag fits:

| Gravity, Width, Bounce | Median tilt | Drop per note |
| --- | --- | --- |
| 0.25, 10 cm, 0.5, aiming 8 cm | 26° | 6.8 to 8 cm |
| 0.25, 9 cm, 0.7 | 21° | 7.2 cm |
| 0.15, 11 cm, 0.6 | 29° | 5.2 cm |
| 0.5, 10 cm, 0.7 | 12° | 15 cm |
| 1, 8 cm, 0.7 | 5° | 15 to 17 cm |

Neither lever helps: bars 9 cm long struck on their inner third tilt 13 to 16° but fall 6 to 11 cm and read as square slabs, the strike on the inner third of a 3 cm bar moves the tilt by a degree, and columns that drift sideways by 2 to 3.5 cm per note lose their straightness without a smaller drop. At 12°, Gravity 0.5, the two columns' bars read parallel in the film; at 26° they read as a V.

**Same-column step on fast notes.** Two limits bound it. From below, the marble crossing into a column passes under the bar two notes up, so that bar must stand a bar's thickness, a marble's diameter and the flight's height above the landing: about 6.4 cm at Gravity 0.25 and 7.3 cm at 0.35 on 0.235 s hops, 0.7 to 0.8 L. From above, a bar may ask at most the fall that leaves the marble a real bounce (`mostDrop` in `fit-bars.ts`): about 3.3 cm per note at 0.25 and 4.6 cm at 0.35 on those hops. A Zigzag aims for 4.5 cm per note at Bounce 0.5, half a bar, and slower notes fall more where they must. Measured on the reference's 58 hits as Zigzags of 8 notes (`.local/recreation-5/`):

| Zigzag, Gravity | Notes on time | Same-column step, median | On two fast hops | Median tilt |
| --- | --- | --- | --- | --- |
| Width 10 cm, Bounce 0.5, aiming 8 cm, 0.35 | refused at Note 31 | | | 36° |
| Width 10 cm, Bounce 0.5, aiming 4.5 cm, 0.35 | 58/58 | 1.04 L | 0.74 L | 33° |
| Recreation 4's settings, 0.35 | 58/58 | 1.20 L | 1.05 L | 27° |
| Width 8 cm, aiming 4.5 cm, 0.35 | 58/58 | 1.25 L | 1.01 L | 27° |

At Gravity 0.25 no Width plays the reference's 0.21 to 0.25 s notes within 40°: tan(tilt) ≈ 2s / (gT²) asks 43° at Width 8 cm and 50° at 10 cm, and at 7 cm the crossing marble strikes the bar above. At 0.3 the defaults play the first 32 notes. Aiming the takeoff at the roll rule's rise instead of a full bounce's lets Width 7 cm play all 58 at 0.3 (1.15 L, 28°), but a rest's Curved Rail inside a Zigzag then stops fitting, so it isn't used. Wider Widths tilt more, so dense and flat stay a choice of Gravity: 0.35 for the reference's fast notes.

**Reference against us.** From the baked camera:

| | Marble in frame width, median | Camera distance, median |
| --- | --- | --- |
| Reference short | about 7.5 % | |
| Jingle Bells | 5.1 % | 0.65 m |
| Reference 20 | 7.3 % | 0.48 m |

**The opening.** Jingle Bells' box spans 0.78 m along the wall. It needs about 0.81 m of distance for a 10 % margin, past the 0.79 m at which a marble still spans 4.5 % of the frame width, so it opens with 9 %.

**Film endings.** The tail after the last note is 0.4 s (`SONG_TAIL`), the longest that keeps the last marble in the final frame on the song fixtures. From above and leaning, the `zigzag` technique fixture's marble reaches the bottom edge in its last frames. With Bowls catching it, 0.6 to 1.5 s.

**Flat Light against Fast.** The wall's median color stays within 12 per 8-bit channel per theme, the most on Pegboard with a blue wall and at most 7 on the built-in walls (`check_flat_colors.py`), at about 16 ms per 360 × 640 frame, through a per-theme exposure and sheen, and a wall sheen for the room a wall reflects whatever its color. A project theme's changed light or background isn't modeled in Flat Light, only its wall.

**Bloom** is cheap at quality Low and only runs while `bloom > 0`; Flat Light skips it.

### One marble, placed in Next's order

One marble with the other notes as Backing, Node, single thread (`scripts/one-marble-measure.ts`). Plain places a platform per note and fills each rest with the first of Curved Rail, Switchback and Rail that fits, with no going back.

| Melody | Gravity .25 | .3 | .35 | .5 |
|---|---|---|---|---|
| Jingle Bells, plain | 51 of 51 | 51 of 51 | 26 of 51 | 51 of 51 |
| Jingle Bells, Zigzag first | 51 of 51 | 51 of 51 | 36 of 51 | 51 of 51 |
| Jingle Bells, Build Track | 51 of 51 | 41 of 51 | 51 of 51 | 51 of 51 |
| `reference-20`, all three | 48 of 48 | 48 of 48 | 48 of 48 | 48 of 48 |
| Ode to Joy, plain | 47 of 47 | 43 of 47 | 47 of 47 | 47 of 47 |
| Ode to Joy, Zigzag first | 47 of 47 | 42 of 47 | 47 of 47 | 47 of 47 |
| Ode to Joy, Build Track | 47 of 47 | 47 of 47 | 47 of 47 | 47 of 47 |

A Curved Rail fits 46 of the 53 rests met, and nothing fits 2, both the 1 s rest at 16 s of Jingle Bells. Zigzag first costs up to 14 times the simulations of plain on Ode to Joy, 34752 against 2556, where its stretches often don't fit, and fewer on `reference-20`, where they do. The camera stays at its 0.48 m on all of them.

### A slanted guide line

Sideways speed is slope times descent rate. On `reference-20` and Jingle Bells' melody Build Track plays every note up to 2 m sideways per meter of drop, and loses notes at 3: the limit lies between 0.36 and 0.53 m/s at Gravity 0.25 and between 0.52 and 0.77 m/s at 0.5. Dots stay about the same distance from the line up to there, 5 to 10 cm at the median. Keep the line straight down to the first note. Fitted over 16 notes of `reference-20`, a Staircase on a line holds from slope 0.5 to 2, within 1 cm at the median, and steps under a bar's length at lower slopes fail. A Zigzag holds up to about slope 0.5 with a wide enough Width, and past that it stops crossing.

## Scale

Blender's unit is the meter, and the purchased Marble Race Kit uses real scale: marbles 16 mm, track modules about 0.2 m. MidiMarble works in the same units, with a default kit 1.5 times that size (24 mm marbles), so Rapier and Blender share units and lighting and depth of field behave like real objects.

The Marble Race Kit (`assets/3D/blender/Marble Race Kit_v2.2`) is a purchased local reference for proportions and a personal library. It doesn't ship with the app.
