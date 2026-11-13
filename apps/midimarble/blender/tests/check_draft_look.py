"""Draft shows Final's look: in every built-in theme and with a changed Wall color, a Draft frame's median color, which
is the wall's, stays close to the Final frame's at the same size, as only the samples differ. Nothing casts a shadow in
either without being seen: not the wall, not anything hidden from the camera, and not a surface drawn only Blended,
such as mist.

Part of `blender:check`. Expects the package `blender:check` and `blender:preview` write (`tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30`).

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_draft_look.py
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker.ops import Worker  # noqa: E402
from mm_worker.preview import temporary  # noqa: E402
from mm_worker.render import PRESETS, engine_settings  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / '.local' / 'preview'
PACKAGE = OUT / 'package'
VARIANT = '.cache/draft-check.json'
# Channels of 8-bit display color; fewer samples move the median of a mottled wall a little
TOLERANCE = 6
FRAME = 300
WIDTH, HEIGHT = 360, 640
CASES = (
    ('Pegboard', 'pegboard', None),
    ('Studio', 'studio', None),
    ('Neon', 'neon', None),
    ('Studio with an orange wall', 'studio', {'wallColor': '#c4623a'}),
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
    # The fixture's own look (Jingle Bells wears Christmas) stays out, so each case shows its theme as a new project
    # wears it, with only the case's Wall color on top
    base = {key: value for key, value in json.loads(description.read_text()).items() if key not in LOOK_FIELDS}
    base.update(decor=[], wallTexts=[])
    bpy.ops.wm.read_homefile(use_empty=True)
    worker = Worker(PACKAGE)
    failures, lines = [], []
    for label, theme, overrides in CASES:
        (PACKAGE / VARIANT).write_text(json.dumps({**base, 'theme': theme, **({'themeOverrides': overrides} if overrides else {})}))
        worker.handle('apply_scene', {'descriptionPath': VARIANT})
        scene = bpy.context.scene
        scene.frame_set(FRAME)
        draft = median_color(scene, engine_settings(scene, 'eevee', PRESETS['draft']['eevee'], WIDTH, HEIGHT), OUT / 'draft-check-draft.png')
        final = median_color(scene, engine_settings(scene, 'eevee', PRESETS['final']['eevee'], WIDTH, HEIGHT), OUT / 'draft-check-final.png')
        worst = float(np.abs(draft - final).max())
        lines.append('%s  %-26s Final %s Draft %s (largest channel difference %.0f)'
                     % ('ok ' if worst <= TOLERANCE else 'BAD', label, final.round().astype(int).tolist(),
                        draft.round().astype(int).tolist(), worst))
        if worst > TOLERANCE:
            failures.append(label)
        unseen = unseen_casters(scene)
        lines.append('%s  %-26s casts no shadow without a visible caster%s' % ('ok ' if not unseen else 'BAD', label, ': ' + ', '.join(unseen) if unseen else ''))
        if unseen:
            failures.append(label + ' (shadows without a caster: ' + ', '.join(unseen) + ')')
    (PACKAGE / VARIANT).unlink()
    mist = blended_casts(bpy.context.scene)
    lines.append('%s  %-26s a Blended-only surface casts no shadow' % ('ok ' if not mist else 'BAD', 'Mist'))
    if mist:
        failures.append('a Blended-only surface casts a shadow')
    print('\n'.join(lines))
    if failures:
        raise AssertionError('Draft look check failed in: %s' % ', '.join(failures))


def unseen_casters(scene):
    """Objects that would cast a shadow in Draft or Final without being seen: the wall, which only receives them, or
    anything hidden from the camera"""
    with temporary(engine_settings(scene, 'eevee', PRESETS['draft']['eevee'], WIDTH, HEIGHT)):
        return sorted(obj.name for obj in scene.objects if not obj.hide_render and obj.type in ('MESH', 'CURVE', 'FONT', 'SURFACE', 'META')
                      and obj.visible_shadow and (obj.get('mm_role') == 'studio.wall' or not obj.visible_camera))


def blended_casts(scene):
    """Adds a mist plane drawn Blended and reports whether it would cast a shadow in a film"""
    material = bpy.data.materials.new('Draft check mist')
    material.surface_render_method = 'BLENDED'
    mesh = bpy.data.meshes.new('Draft check mist')
    mesh.from_pydata([(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0)], [], [(0, 1, 2, 3)])
    mesh.materials.append(material)
    mist = bpy.data.objects.new('Draft check mist', mesh)
    scene.collection.objects.link(mist)
    with temporary(engine_settings(scene, 'eevee', PRESETS['final']['eevee'], WIDTH, HEIGHT)):
        casts = mist.visible_shadow
    bpy.data.objects.remove(mist, do_unlink=True)
    return casts


main()
