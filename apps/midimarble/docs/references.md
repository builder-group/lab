# References

What the app must be able to produce, and what measurements set its defaults. Reference media stays outside the repository; paths below are local.

## Reference short

Source: `~/Downloads/Legendary-Meme-Songs-SnapYT.App.mp4` from [@virtual3dworld_1000](https://www.youtube.com/@virtual3dworld_1000/shorts). 360×640, 30 fps, 56 seconds.

- **Structure:** one continuous shot. A medley of six songs of 8 to 14 s, each a section with its own skins: gold bars with chrome devices, copper bars, dark housings with white keys, silver bars and dark knobs with glowing red tops. The song title appears as screen-fixed text at each section's start. A short curved wire joins each section to the next. The run ends in a catch: the marble drops into a cage of chrome wires posted to the wall, and the film ends with it in frame.
- **Track:** one blue glass marble, about a third of a bar's length. Pieces form two parallel diagonal columns and the marble zigzags between them, often a different skin per column. Pieces in a column are evenly spaced, the same size and angle, so the rhythm is visible. Bars stand about 13 cm out, about 3.6 marble widths long in the image from the side. Pieces react on hits.
- **Timing:** 3.7 to 4.4 audio onsets per second, median gap about 240 ms. Hits follow a subset, so a run needs reliable hits at 250 to 500 ms and occasional passages near the 180 ms minimum.
- **Camera:** close through a wide lens, about 30 mm and 20 marble diameters away, tilted about 31° from the wall normal. Bars fan out from a point about a frame width from the center, spread 22° in the frame. It travels continuously with the marble slightly above center and hardly rolls, about 0.4° per second.
- **Look:** a pale lavender-gray wall, one soft sun from the upper right, short soft shadows to the lower left; dark metal with thin bright edges. Measured: wall L* 57, a 6, b −10; gold L* 41, chroma 33; 1 % of piece area over L* 80; marble L* 33, chroma 42. Studio's defaults aim at these.
- **Pieces:** a gold piece is a thin plate curled up at the end, on a dark chassis with a chrome bumper; a section's second skin is a chrome device. Studio's plain bars are built this way, as one body from the wall out. Its marble is Deep Glass, the marble's hue made deep to L* 33 under a clear coat: nearly clear glass took the wall's lightness and read pale. On four matching frames of Reference 20, reference first: wall L* 58 and 59, gold L* 37 and 36, gold chroma 29 and 31. The reference pairs two skins per section, one per column, so a live Zigzag's second column wears the first column's `partner` (Gold and Copper with Chrome Device, Silver with Dark Housing).

## Second reference: pitch-colored tubes

A frame from @marvinblend, "Internet Classics", Boomwhackers section. Not stored in the repository.

- Two marbles share one frame, each with a dense column, so two marbles side by side are a legitimate format
- Tubes about 15 to 20 % of the frame width, marbles about 5 %, colored by note so pitch is visible
- Tubes point into depth at varied angles on wire brackets, adding depth without changing the contact surface
- Titles are a screen overlay, not wall text

## Targets

1. **Reference short:** recreated through the app as the last step. Use an original or public-domain melody for anything committed or shared. The reference audio may be used locally to compare timing density.
2. **Jingle Bells:** the whole refrain, 115 hits on two marbles, from `fixtures/jingle-bells.mid`

A target passes when every hit lands within 20 ms of its note, the film renders without manual Blender edits, and a side-by-side review shows comparable structure and polish.

## What good tracks do

Measured from the reference short and an earlier Jingle Bells film, with both channels' shorts viewed by eye. L is the bar length in the image, W the frame width, d the marble diameter. Starting ranges in image space, not limits; they inform Patterns and tests, and none is a rule in the app.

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

The reference fans its bars out, shows their tops and gives every piece depth. It takes four things together, none of them physics:

- **A wide lens, close:** 30 mm at 55 cm. The marble spans 5.9 % of the frame width, the reference's median over 600 frames, and the vanishing point sits just beside the frame.
- **From the right, nearly level:** Turn 95°, Tilt 0.56, 32° to the right of straight on and 3° above. Measured from the reference: the bars' long edges meet 880 to 1230 px right of the center of a 540 px frame (48 to 57° through our lens), 10 to 50 px above it (0 to 4° up), and their near ends are on the left. Of the angles filmed on the test short from 50° to 27° right, 32° came closest by eye: its two zigzag columns read as separate rows of bars, which 50° and 43° merge into one band, and the right column's bars still recede, where at 27° they look stubby.
- **An upright frame:** Sway 0. The marble's free flight, fitted in 142 stretches of the reference, falls straight down the image (median 0.0°, quartiles ±3°); the lean the eye sees is the run drifting down and to the right across the wall. Sway leans the frame by up to 30° × sin(2 · Turn): 30° from above and to the left (Turn 225°), none from the side.
- **Bars as one body:** platforms 3 cm along the wall and 13 cm deep, the marble's path at half that. From the default camera most of a bar's length in the image is its depth out of the wall. Measured in marble widths along each bar's long axis (dark blobs at the same four moments, the marble 5.9 % of the frame width in both): the reference's bars 3.64 (quartiles 3.17 to 4.08, 77 bars in 8 frames), ours at 15 cm 4.05 (3.70 to 4.57), 4 to 19 % longer at matched moments; at 12 cm 3.50, at 10 cm 3.00. 13 cm matches. A 9 cm slab on a 6 cm post read as a long thin shape from above. Hops and columns stay spaced by `PLACEMENT_LENGTH`, 9 cm, since spacing by 3 cm stopped repeated Next at 4 of 16 hits on a 0.25 s run.

On the reference's 58 hits rebuilt as Zigzags at Gravity 0.35, Eevee stills at ten matched moments:

| | Turn 90°, 9 cm bodies, clear marble | Today | Reference |
| --- | --- | --- | --- |
| Blobs per frame | 9.9 | 8.6 | 12.9 |
| Coverage | 8.8 % | 11.3 % | 13.1 % |
| Marble in frame width | 6.7 % by eye | 7.2 % | 7.1 % |
| Pieces framed, mean | 8.6 | 9.5 | |

Today's bodies overlap from above, so pieces merge into fewer blobs while covering more. The rest of the gap is spacing: the same-column step there is 1.16 to 1.36 L against the reference's 0.8 to 1.0 L, as Zigzags that play its 0.25 s hits need Gravity 0.35. The camera can't close it without giving up the hero: at 52 cm it frames 10.4 pieces at a 6.5 % marble.

Physics stays out of it:

- Depth is visual. Colliders keep a fixed 4.5 cm (`COLLIDER_DEPTH`), since at 9 cm Jingle Bells missed 53 of 115 hits from Rapier's rounding alone.
- The marble is drawn at half the median platform Depth (`pathDepth`), a look only; rails, the Bowl and windmills stand at that depth on posts.
- Touching is measured only in the wall plane; bars may lie over each other in the film's view, as in the reference.
- Themes use f/32, so the frame's ends stay sharp.

## Measured limits

**Density needs gravity and short hops.** The drop per hit is (1 − e) / (1 + e) · gT² / 2. Gravity 0.25 is the default. Hops shorter than a 9 cm bar's spacing (3.5 and 6 cm) framed no more bars and made the run fall apart under a 0.17° edit. Frames every third of a second over 19 s:

| | Blobs per frame | At most 6 blobs | Cut by the edge | Coverage |
|---|---|---|---|---|
| Reference | 13.3 | 0 % | 3.4 | 14.1 % |
| `reference-20` rebuilt at Gravity 0.25 | 10.9 | 0 % | 2.0 | 8.6 % |
| The fixture as stored, Gravity 0.5 | 6.9 | 33 % | 1.2 | 4.7 % |
| Jingle Bells, Gravity 0.25 | 15.8 | 0 % | 3.4 | 7.0 % |

Bars in frame on `reference-20` go 6.1, 8.4, 9.2, 10.2 at Gravity 0.5, 0.35, 0.3, 0.25. Build Entire Track leaves every hit of every fixture on time at 0.25; at 0.2 `reference-20` loses one of 48.

**Bounce.** Above e ≈ 0.71 a marble rises past the previous piece of the other column; the default is 0.65. A roll is a rise under 0.5 marble radii along the normal within 0.1 s: dead bars reach 0.11 to 0.19 radii, real bounces 0.71 and up.

**Tight columns.** A hop under about 1.4 L at half gravity and half-second notes gets stuck on restrikes. Hop height goes with the square of the interval, so this closes with faster notes or less gravity, not placement.

**Marbles side by side.** `MARBLE_SPACING` stays 0.26 m. Rebuilds at 0.16 to 0.22 m gave no clean build that frames closer, as built marbles stay 0.26 to 0.29 m apart at every spacing. Closer two-marble films need bands that interleave by design.

**How often Patterns fit,** from `scripts/pattern-measure.ts --gravity <g>`: each Pattern on 638 real ranges of the eight fixtures (2 to 16 hits at a song's start, middle and end, and the longest silences), no Width asked. A fit counts only if the result keeps its hits on time, turns none off time and adds no Problem. None of the 638 left a track worse at any Gravity.

| | Gravity 0.25 | Jingle Bells | Gravity 0.35 | Jingle Bells | Fixtures' own, mostly 0.5 | Jingle Bells |
| --- | --- | --- | --- | --- | --- | --- |
| Zigzag, no pieces | 137/144 | 39/42 | 141/144 | 39/42 | 139/144 | 37/42 |
| Staircase, no pieces | 111/144 | 25/42 | 119/144 | 26/42 | 121/144 | 26/42 |
| Curved Rail, no pieces | 31/31 | 14/14 | 23/31 | 8/14 | 28/31 | 14/14 |
| Zigzag, after Build | 112/144 | 20/42 | 132/144 | 31/42 | 132/144 | 30/42 |
| Staircase, after Build | 84/144 | 10/42 | 102/144 | 13/42 | 106/144 | 11/42 |
| Curved Rail, after Build | 18/31 | 8/14 | 16/31 | 8/14 | 15/31 | 9/14 |

After a build at 0.25 most refusals say a later bar would be struck twice. Fast rhythm is the other limit: even hits 0.25 s apart at 0.25 play 4 of 16 at Width 10 cm and 16 of 16 at 8 cm. A Staircase on Jingle Bells runs into the other marble's pieces across a 26 cm band. A Curved Rail after a build fails mostly at a note whose arrival it changes, since it replaces a bounce. A check on built Jingle Bells takes about 2 s to say yes and 7 s to say no.

**Patterns and tilt,** on the reference's hit times:

| Gravity, Width, Bounce | On time | Median tilt | Gap falls |
| --- | --- | --- | --- |
| 0.5, 14 cm, 0.5 | 58/58 | 29° | 5, 11, 8 cm |
| 0.5, 14 cm, 0.65 | 55/58 | 28° | 17, 10, 10 cm |
| 0.5, 14 cm, 0.35 | 58/58 | 27° | 5, 13, 9 cm |
| 1, 14 cm, 0.5 | 58/58 | 16° | 30, 11, 12 cm |
| 1, 11 cm, 0.5 | 58/58 | 13° | 56, 11, 10 cm |

Bounce doesn't lower tilt; Gravity does. Build Entire Track on the same hits falls 35, 81 and 303 cm in those gaps.

**Dense and flat together aren't reachable in straight columns.** At a bar the marble's velocity turns from one column's way to the other's, so tan(tilt) ≈ 2s / (gT²), with s how far it crosses in a hop of T seconds, whatever the Bounce or drop. With 3 cm bars s is Width less about 1.5 cm, so 10° at Width 10 cm takes gT² ≈ 1 m: Gravity 0.6 at 0.4 s notes, 1.6 at the reference's 0.25 s. A small drop at that gravity needs a bounce near 0.8, and then the marble strikes the bar two notes above, so the fits keep the bounce about 0.65. On `reference-20`'s 0.4 s notes:

| Gravity, Width, Bounce | Median tilt | Drop per note |
| --- | --- | --- |
| 0.25, 10 cm, 0.5, aiming 8 cm | 26° | 6.8 to 8 cm |
| 0.25, 9 cm, 0.7 | 21° | 7.2 cm |
| 0.15, 11 cm, 0.6 | 29° | 5.2 cm |
| 0.5, 10 cm, 0.7 | 12° | 15 cm |
| 1, 8 cm, 0.7 | 5° | 15 to 17 cm |

What 10° costs on the reference's own hops (fastest 0.213 s, median 0.245 s), at Width 10 cm and a drop of 0.5 L: Gravity 1.6 to 2.2 with a bounce near 0.83, the marble landing at 2.2 to 2.5 m/s against today's 0.65, and rising about 10 cm over each bar, so the bar above in the other column must stand at least 1.45 L above the landing, against the reference's 0.8 to 1.0 L; Width 8 cm needs Gravity 1.25 to 1.65 for the same 1.4 L. A smaller kit is the same knob as Gravity: tan(tilt) goes with Width over gT², so 10° at Gravity 0.3 takes a 4 mm marble. The lower bound on the step goes 1.44, 1.11, 0.95, 0.85 and 0.74 L at 10, 15, 20, 25 and 34° on 0.235 s hops (Gravity 1.79, 1.18, 0.87, 0.68, 0.47). The film doesn't flatten ours: bars at a median 34° in the wall stand 34° from the column's normal in the default camera's frame too. So the reference's ~10° with a 0.9 L step isn't a ballistic zigzag in the wall plane; 20 to 25° at Gravity 0.7 to 0.9 is the nearest that keeps its step.

Neither longer bars nor where they're struck helps: 9 cm bars struck on their inner third tilt 13 to 16° but fall 6 to 11 cm and read as square slabs. At 12° the two columns read parallel in the film; at 26° they read as a V.

**Same-column step on fast notes.** From below, the marble crossing into a column passes under the bar two notes up, which must stand a bar's thickness, a diameter and the flight's height above the landing: about 6.4 cm at Gravity 0.25 and 7.3 cm at 0.35 on 0.235 s hops, 0.7 to 0.8 L. From above, a bar may ask at most the fall that leaves a real bounce (`mostDrop` in `fit-bars.ts`): about 3.3 cm per note at 0.25, 4.6 at 0.35. A Zigzag aims for 4.5 cm per note at Bounce 0.5. On the reference's 58 hits as Zigzags of 8 notes:

| Zigzag, Gravity | Notes on time | Same-column step, median | On two fast hops | Median tilt |
| --- | --- | --- | --- | --- |
| Width 10 cm, Bounce 0.5, aiming 8 cm, 0.35 | refused at Note 31 | | | 36° |
| Width 10 cm, Bounce 0.5, aiming 4.5 cm, 0.35 | 58/58 | 1.04 L | 0.74 L | 33° |
| Recreation 4's settings, 0.35 | 58/58 | 1.20 L | 1.05 L | 27° |
| Width 8 cm, aiming 4.5 cm, 0.35 | 58/58 | 1.25 L | 1.01 L | 27° |

At Gravity 0.25 no Width plays the reference's 0.21 to 0.25 s notes within 40°; at 0.3 the defaults play the first 32. Aiming the takeoff at the roll rule's rise lets Width 7 cm play all 58 at 0.3, but then a rest's Curved Rail inside a Zigzag stops fitting, so it isn't used. Dense and flat stay a choice of Gravity: 0.35 for the reference's fast notes.

**Width by hop speed.** Without a Width asked, a Zigzag starts from the widest, up to 10 cm, whose fastest hop the tan(tilt) estimate puts within the Tilt Limit plus 5° (`widthForHops`), since a fit's bars run about 5° flatter than the estimate: 10 cm plays 0.235 s hops at Gravity 0.3 within 40° though it estimates 46°. On 0.21 s hops at 0.3 that is 8 cm; on 0.235 s and slower it stays 10 cm. A narrower Width only as a fallback after 10 cm changes nothing, as the check spends its runs on the first. On the reference's 58 hits at Gravity 0.3, Build Entire Track, before and after:

| | Notes, Problems | Pieces in frame, mean | Frames with 6 or fewer | Section 2 | Same-column step per section | Tilt, median, per section |
| --- | --- | --- | --- | --- | --- | --- |
| Width 10 cm | 58/58, 0 | 9.2 | 17 % | Zigzag over 3, then Platforms; columns 1.84 L apart | 1.14, 1.84, 0.98 L | 36, 16, 34° |
| By hop speed | 58/58, 0 | 9.4 | 20 % | Zigzags over 8 and 5 at 8 cm, Platforms on the last 4; columns 1.04 L apart | 1.14, 1.55, 0.98 L | 36, 31, 34° |

**Framing.** The marble spans about 7.5 % of the frame width in the reference, 7.3 % on Reference 20 at 0.48 m and 5.1 % on Jingle Bells at 0.65 m. Jingle Bells' opening box spans 0.78 m along the wall; it needs about 0.81 m of distance for a 10 % margin, past the 0.79 m at which a marble still spans 4.5 %, so it opens with 9 %.

**Film endings.** The tail after the last note is 0.4 s (`SONG_TAIL`), the longest that keeps the last marble in the final frame on the song fixtures; with Bowls catching it, 0.6 to 1.5 s.

**Render time.** Measured on this 18 GB Mac on copies of the test week's films: Final from 10 frames spread over each, extrapolated; Draft as whole films through `render_film`. Alone is 696 frames with mist, Friday the 13th 756 frames with fog cards, 4,600 objects and 4.7 million faces of Decor.

| | Alone | Friday the 13th |
| --- | --- | --- |
| Final, 1080p, 32 samples, before | 3.1 s a frame, 37 min | 5.7 s a frame, 73 min |
| Final, mist and fog with their Shadow off, glass marble casting (5 frames) | 1.86 s, 22 min | 1.89 s, 24 min |
| Final, their assets as built, Shadow on | 3.2 s, 37 min | 5.5 s, 70 min |
| Draft, Workbench before | 0.09 s, 1 min | 0.4 s, 5 min |
| Draft, Eevee 720p at 8 samples in runs of 8 | 0.29 s, 3.4 min | 0.33 s, 4.2 min |
| `preview_frame` at 540 px, before and after | | 4.1 to 5.9 s, 0.85 to 1.2 s |

- **Shadows are most of a Final frame,** and the sun's jittered soft shadow re-renders its shadow maps every sample, so the cost is samples times shadow work. Turning shadows off took Friday from 5.6 to 1.2 s, and lost the look.
- **Mist, fog cards and halos casting shadows were the rest:** they cover much of the sun's shadow maps. With them casting none, Alone took 1.8 s and Friday 1.9 s, at SSIM 0.999 against the frames before; the tint their shadow added can't be seen. They are all the agents' own assets (Alone's 60 mist and veil cards, Friday's 24 fog cards, lake mist, halo and glints), so the assets guide asks for their Shadow off; a glass marble keeps its shadow, which costs Alone nothing measurable.
- **Kept for the look:** 16 samples halves the time but leaves the long shadows lighter (SSIM 0.994 on Friday), as soft shadows converge over samples; half shadow resolution softens them on Friday; drawing Blended surfaces Dithered drops their shadow tint and changes the fog. Raytracing, Fast GI, Bloom, depth of field and a larger shadow pool each cost under 5 %.
- **Per frame:** a `render()` builds the render scene anew, about 0.4 s at 1080p on Friday and less on Alone. An animation render keeps it between frames: a third off a Draft frame on Friday, a seventh on Alone, 0 to 7 % of a Final frame. Writing a PNG takes 80 ms at 1080p, a JPEG 5 ms at 720p; encoding is seconds.
- **Cancel** interrupts the render inside a frame: a Final stopped and answered in 0.5 s on `blender:film`'s film, and Eevee broke off a Friday the 13th frame 1.1 s after the signal.
- **`preview_frame`** spent 2.5 s in Eevee, mostly the shadows of the mist and fog cards, and 1.5 s finding each holder's objects for the ID image, as `children` scans every object; a re-apply spent 1.5 s the same way.

### One marble, placed in Next's order

One marble with the other notes as Backing, Node, single thread (`scripts/one-marble-measure.ts`). Plain places a platform per note and fills each rest with the first of Curved Rail, Switchback and Rail that fits, with no going back.

| Melody | Gravity .25 | .3 | .35 | .5 |
|---|---|---|---|---|
| Jingle Bells, plain | 51 of 51 | 51 of 51 | 26 of 51 | 51 of 51 |
| Jingle Bells, Zigzag first | 51 of 51 | 51 of 51 | 36 of 51 | 51 of 51 |
| Jingle Bells, Build | 51 of 51 | 41 of 51 | 51 of 51 | 51 of 51 |
| `reference-20`, all three | 48 of 48 | 48 of 48 | 48 of 48 | 48 of 48 |
| Ode to Joy, plain | 47 of 47 | 43 of 47 | 47 of 47 | 47 of 47 |
| Ode to Joy, Zigzag first | 47 of 47 | 42 of 47 | 47 of 47 | 47 of 47 |
| Ode to Joy, Build | 47 of 47 | 47 of 47 | 47 of 47 | 47 of 47 |

A Curved Rail fits 46 of the 53 rests met; nothing fits 2, both the 1 s rest at 16 s of Jingle Bells. Zigzag first costs up to 14 times the simulations of plain on Ode to Joy, where its stretches often don't fit.

### A slanted guide line

Sideways speed is slope times descent rate. On `reference-20` and Jingle Bells' melody, Build Entire Track plays every note up to 2 m sideways per meter of drop and loses notes at 3: the limit lies between 0.36 and 0.53 m/s at Gravity 0.25 and between 0.52 and 0.77 m/s at 0.5. Keep the line straight down to the first note. A Staircase on a line holds from slope 0.5 to 2; a Zigzag up to about 0.5 with a wide enough Width, and past that it stops crossing.

## Scale

Blender's unit is the meter, and the purchased Marble Race Kit uses real scale: marbles 16 mm, track modules about 0.2 m. MidiMarble works in the same units with a default kit 1.5 times that size (24 mm marbles), so Rapier and Blender share units and lighting and depth of field behave like real objects. The kit (`assets/3D/blender/Marble Race Kit_v2.2`) is a local reference for proportions and a personal library; it doesn't ship with the app.
