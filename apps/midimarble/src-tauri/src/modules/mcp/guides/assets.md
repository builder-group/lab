# Making assets

A skin or Decor item is a `.blend` plus `manifest.json`, built with headless Blender and brought in with `add_asset`; the person then finds it under **Made by Agent**. Work in the project's `agent/scratch/`. Blender is usually at `/Applications/Blender.app/Contents/MacOS/Blender`.

## asset.blend

Exactly one collection named `MM_ASSET` holds the model. Model in meters. Pack every texture (`bpy.ops.file.pack_all()`).

- **Skin**: origin at the center of the contact surface; the face the marble touches lies at z = 0 and the body extends toward -Z. The app orients it on the piece. Fit the piece's `params`, such as a platform's `length` (`get_state({ only: ['pieces'] })`).
- **Marble skin** (`pieceType: 'marble'`): a sphere with its origin at the marble's center, scaled from `fittedParams.radius`, the radius you built it at, to the marble's (`get_state.marbles[].radius`). Often `marble:glass` in the marble's color is all you need.
- **Decor**: origin at the center of the back face, flat on the wall, +Z toward the camera. Keep the geometry cheap, since it repeats.
- **Mist, fog cards, halos and glows**: draw them see-through (Render Method Blended, or a constant Alpha below 1). In Decor, a part whose materials are all see-through casts no shadow on its own: such a shadow is barely seen yet can take most of a frame's time. A skin keeps every shadow, so turn Shadow off on a see-through skin part yourself (`obj.visible_shadow = False`).
- **Reaction parts**, optional: child objects named `MM_REACT_<Name>` with a custom property `mm_reaction` set to `press`, `wobble` or `glow`, animated on hits. Keep presses small.

Build it from a script, starting from an empty file:

```sh
"/Applications/Blender.app/Contents/MacOS/Blender" --background --factory-startup --python build_asset.py
```

```python
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
collection = bpy.data.collections.new('MM_ASSET')
bpy.context.scene.collection.children.link(collection)
# ...build objects, link them to collection...
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath='asset.blend')
```

## manifest.json

```json
{
  "$schema": "marble-asset@1",
  "id": "gold-bar",
  "label": "Gold bar",
  "role": "skin",
  "pieceType": "platform",
  "fittedParams": { "length": 0.09 },
  "reactions": [{ "part": "MM_REACT_Cap", "kind": "glow" }],
  "properties": [{ "name": "Patina", "type": "number", "default": 0.3, "min": 0, "max": 1 }],
  "notes": "What it is and how its parts move"
}
```

- The manifest's `role` is `skin` or `decoration`; `add_asset`'s `role` is `skin` or `decor`.
- `id`: lowercase letters, digits and `-`; a taken id gets a free suffix.
- For Decor, `fittedParams` takes `width` and `height` in meters, which keep it clear of the run.
- `properties`, optional, are inspector rows written to the material inputs and nodes of that name.
- Put a `preview.png` beside it, a small square render, for its tile.

## add_asset

`add_asset({ path, role: 'skin', name: 'Gold bar', pieceType: 'platform' })`, `path` being a folder with those files or the `.blend` with `manifest.json` beside it. `name`, `role` and `pieceType` override the manifest and can be left out when it has them. It checks the manifest and answers with the item's id and how to use it; nothing changes on screen until you use it.

`pack: 'Christmas'` groups items in a Pack of this project. To keep items for other projects, `run_command('film.addToPack', { pack, items: [ids] })` copies them into a Pack made on this Mac (`film.newPack` makes one; see the film-look guide). Packs hold themes, skins and decor only.
