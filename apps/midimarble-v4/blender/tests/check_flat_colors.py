"""Flat Light frames show the theme's colors: the median color of a Flat Light frame, which is the wall's, stays
close to the Fast frame's in every built-in theme and in project themes with a changed Wall color, and is the same at
two points of the film whatever the camera does. The Draft export renders with these settings; Live Preview's Eevee
frame is the Fast one. Nothing casts a shadow in Flat Light or Fast without being seen: not the wall, not anything
hidden from the camera, and Pegboard's wall alone in Flat Light is even.

Part of `blender:check`. Expects the package `blender:check` and `blender:preview` write (`tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30`).

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_flat_colors.py
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker.live_preview import SAMPLES as FAST_SAMPLES  # noqa: E402
from mm_worker.ops import Worker  # noqa: E402
from mm_worker.preview import temporary  # noqa: E402
from mm_worker.render import PRESETS, engine_settings  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / '.local' / 'preview'
PACKAGE = OUT / 'package'
VARIANT = '.cache/flat-check.json'
# Channels of 8-bit display color; the Fast wall is mottled and its grid or peg holes move the median a little
TOLERANCE = 12
FLAT_SAMPLES = PRESETS['draft']['workbench']
FRAMES = (300, 760)
WIDTH, HEIGHT = 360, 640
CASES = (
    ('Pegboard', 'pegboard', None),
    ('Studio', 'studio', None),
    ('Neon', 'neon', None),
    ('Studio with an orange wall', 'studio', {'wallColor': '#c4623a'}),
    ('Pegboard with a blue wall', 'pegboard', {'wallColor': '#2f6f8f'}),
    ('Neon with a slate wall', 'neon', {'wallColor': '#405070'}),
)
# A project's changes on top of its theme in the scene description
LOOK_FIELDS = ('themeOverrides', 'themeParts', 'wallKind', 'keyLight', 'lights')


def median_color(scene, settings, path):
    scene.render.filepath = str(path)
    with temporary(settings + [(scene.render.image_settings, 'file_format', 'PNG')]):
        bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(path))
    pixels = np.array(image.pixels[:]).reshape(-1, 4)[:, :3] * 255
    bpy.data.images.remove(image)
    return np.median(pixels, axis=0)


def main():
    description = PACKAGE / '.cache' / 'scene.json'
    if not description.is_file():
        raise SystemExit('Run `tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30` first')
    # The fixture's own look (Jingle Bells wears Christmas: a pale wall and a pooled key light) stays out, so each case
    # shows its theme as a new project wears it, with only the case's Wall color on top
    base = {key: value for key, value in json.loads(description.read_text()).items() if key not in LOOK_FIELDS}
    base.update(decor=[], wallTexts=[])
    bpy.ops.wm.read_homefile(use_empty=True)
    worker = Worker(PACKAGE)
    failures, lines = [], []
    for label, theme, overrides in CASES:
        (PACKAGE / VARIANT).write_text(json.dumps({**base, 'theme': theme, **({'themeOverrides': overrides} if overrides else {})}))
        worker.handle('apply_scene', {'descriptionPath': VARIANT})
        scene = bpy.context.scene
        flat_settings = engine_settings(scene, 'workbench', FLAT_SAMPLES, WIDTH, HEIGHT)
        fast_settings = engine_settings(scene, 'eevee', FAST_SAMPLES, WIDTH, HEIGHT)
        scene.frame_set(FRAMES[0])
        fast = median_color(scene, fast_settings, OUT / 'flat-check-fast.png')
        flats = []
        for frame in FRAMES:
            scene.frame_set(frame)
            flats.append(median_color(scene, flat_settings, OUT / 'flat-check-flat.png'))
        worst = max(float(np.abs(flat - fast).max()) for flat in flats)
        lines.append('%s  %-26s Fast %s Flat Light %s (largest channel difference %.0f)'
                     % ('ok ' if worst <= TOLERANCE else 'BAD', label, fast.round().astype(int).tolist(),
                        flats[0].round().astype(int).tolist(), worst))
        if worst > TOLERANCE:
            failures.append(label)
        unseen = unseen_casters(scene, flat_settings, fast_settings)
        lines.append('%s  %-26s casts no shadow without a visible caster%s' % ('ok ' if not unseen else 'BAD', label, ': ' + ', '.join(unseen) if unseen else ''))
        if unseen:
            failures.append(label + ' (shadows without a caster: ' + ', '.join(unseen) + ')')
    # Last, as it takes the scene apart: Pegboard's wall alone in Flat Light shows no shadow. A wall that casts puts a
    # small gray copy of itself where Pegboard's light direction meets the frame, in every Draft
    (PACKAGE / VARIANT).write_text(json.dumps({**base, 'theme': 'pegboard'}))
    worker.handle('apply_scene', {'descriptionPath': VARIANT})
    (PACKAGE / VARIANT).unlink()
    patch = bare_wall_patch(bpy.context.scene, OUT / 'flat-check-wall.png')
    lines.append('%s  %-26s Flat Light wall alone is even (largest channel difference from its median %.0f)' % ('ok ' if patch <= WALL_EVEN else 'BAD', 'Pegboard', patch))
    if patch > WALL_EVEN:
        failures.append('Pegboard wall alone shows a shadow')
    print('\n'.join(lines))
    if failures:
        raise AssertionError('Flat Light check failed in: %s' % ', '.join(failures))


# An even wall in Flat Light has no texture, so its pixels match its median; a shadow at Flat Light's 0.4 is far darker
WALL_EVEN = 6


def unseen_casters(scene, flat_settings, fast_settings):
    """Objects that would cast a shadow in Draft or Final without being seen: the wall, which only receives them, or
    anything hidden from the camera. Workbench casts by the viewport Shadow flag, Eevee by Ray Visibility."""
    names = []
    for settings, casts in ((flat_settings, lambda obj: obj.display.show_shadows), (fast_settings, lambda obj: obj.visible_shadow)):
        with temporary(settings):
            names += [obj.name for obj in scene.objects if not obj.hide_render and obj.type in ('MESH', 'CURVE', 'FONT', 'SURFACE', 'META')
                      and casts(obj) and (obj.get('mm_role') == 'studio.wall' or not obj.visible_camera)]
    return sorted(set(names))


def bare_wall_patch(scene, path):
    """Largest channel difference from the median of a Flat Light frame of the wall with everything else taken away"""
    for obj in [obj for obj in scene.objects if obj.get('mm_role') != 'studio.wall' and obj != scene.camera]:
        bpy.data.objects.remove(obj, do_unlink=True)
    scene.frame_set(FRAMES[0])
    scene.render.filepath = str(path)
    with temporary(engine_settings(scene, 'workbench', FLAT_SAMPLES, WIDTH, HEIGHT) + [(scene.render.image_settings, 'file_format', 'PNG')]):
        bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(path))
    pixels = np.array(image.pixels[:]).reshape(-1, 4)[:, :3] * 255
    bpy.data.images.remove(image)
    return float(np.abs(pixels - np.median(pixels, axis=0)).max())


main()
