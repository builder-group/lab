"""Draft shows Final's look: in every built-in theme and with a changed Wall color, a Draft frame's median color, which
is the wall's, stays close to the Final frame's at the same size, as only the samples differ. Nothing casts a shadow in
either without being seen: not the wall, not anything hidden from the camera. A glass marble, drawn Blended, casts its
shadow on the wall; a mist card made as the assets guide says, with its Shadow off, casts none.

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
from mm_worker import render  # noqa: E402
from mm_worker import themes  # noqa: E402
from mm_worker.render import PRESETS, engine_settings  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / '.local' / 'preview'
PACKAGE = OUT / 'package'
VARIANT = '.cache/draft-check.json'
# Channels of 8-bit display color; fewer samples move the median of a mottled wall a little
TOLERANCE = 6
# A glass marble's shadow: pixels darker by more than this many 8-bit levels, and at least this many of them
SHADOW_STEP = 4
MIN_SHADOW_PIXELS = 20
FRAME = 300
WIDTH, HEIGHT = 360, 640
CASES = (
    ('Pegboard', 'pegboard', None),
    ('Studio', 'studio', None),
    ('Neon', 'neon', None),
    ('Studio with an orange wall', 'studio', {'wallColor': '#c4623a'}),
)
# A project's changes on top of its theme in the scene description
LOOK_FIELDS = ('themeOverrides', 'themeParts', 'wallKind', 'keyLight', 'image', 'lights')


def median_color(scene, settings, path):
    return np.median(render_pixels(scene, settings, path), axis=0)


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
    # The fixture's own Image, the Scene's Exposure and Bloom in Film, lands on Color Management and the Bloom glare
    image = json.loads(description.read_text()).get('image') or {}
    worker.handle('apply_scene', {'descriptionPath': '.cache/scene.json'})
    scene = bpy.context.scene
    exposure = themes.THEMES['studio']['exposure'] + image.get('exposure', 0.0)
    glare = scene.compositing_node_group.nodes.get('Bloom') if scene.compositing_node_group is not None else None
    bloom = glare.inputs['Strength'].default_value / themes.BLOOM_STRENGTH if glare is not None else 0.0
    is_applied = 'exposure' in image and abs(scene.view_settings.exposure - exposure) < 1e-4 and abs(bloom - image.get('bloom', 0.0)) < 1e-4
    lines.append('%s  %-26s Exposure %+.2f and Bloom %.2f from the Image' % ('ok ' if is_applied else 'BAD', 'Image', scene.view_settings.exposure, bloom))
    if not is_applied:
        failures.append('the Image (Exposure %s, Bloom %s) is not applied' % (image.get('exposure'), image.get('bloom')))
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
    (PACKAGE / VARIANT).write_text(json.dumps({**base, 'theme': 'studio', 'marbles': [
        {**marble, 'skin': {'assetId': 'marble:glass'}} for marble in base['marbles']]}))
    worker.handle('apply_scene', {'descriptionPath': VARIANT})
    (PACKAGE / VARIANT).unlink()
    scene = bpy.context.scene
    scene.frame_set(FRAME)
    shaded = glass_shadow_pixels(scene)
    lines.append('%s  %-26s a glass marble casts its shadow on the wall (%d px darker)' % ('ok ' if shaded >= MIN_SHADOW_PIXELS else 'BAD', 'Glass marble', shaded))
    if shaded < MIN_SHADOW_PIXELS:
        failures.append('a glass marble casts no shadow')
    mist = mist_casts(scene)
    lines.append('%s  %-26s a mist card with its Shadow off casts none' % ('ok ' if not mist else 'BAD', 'Mist'))
    if mist:
        failures.append('a mist card with its Shadow off casts a shadow')
    print('\n'.join(lines))
    if failures:
        raise AssertionError('Draft look check failed in: %s' % ', '.join(failures))


def unseen_casters(scene):
    """Objects that would cast a shadow in Draft or Final without being seen: the wall, which only receives them, or
    anything hidden from the camera"""
    with temporary(engine_settings(scene, 'eevee', PRESETS['draft']['eevee'], WIDTH, HEIGHT)):
        return sorted(obj.name for obj in scene.objects if not obj.hide_render and obj.type in ('MESH', 'CURVE', 'FONT', 'SURFACE', 'META')
                      and obj.visible_shadow and (obj.get('mm_role') == 'studio.wall' or not obj.visible_camera))


def glass_shadow_pixels(scene):
    """Pixels the glass marbles darken in a Final frame through their shadows alone: the frame with the marbles casting
    against the same frame with their shadows off. Eevee's samples are the same in both, so nothing else differs."""
    marbles = [obj for obj in scene.objects if obj.type == 'MESH' and any(slot.material is not None and slot.material.name.startswith('MM · glass')
                                                                       for slot in obj.material_slots)]
    if not marbles:
        raise AssertionError('the scene has no glass marble')
    settings = engine_settings(scene, 'eevee', PRESETS['draft']['eevee'], WIDTH, HEIGHT)
    if not all(obj.visible_shadow for obj in marbles) or any(obj in render.shadowless(scene) for obj in marbles):
        return 0
    casting = render_pixels(scene, settings, OUT / 'draft-check-glass.png')
    hidden = render_pixels(scene, settings + [(obj, 'visible_shadow', False) for obj in marbles], OUT / 'draft-check-glass-off.png')
    return int(((hidden - casting).max(axis=1) > SHADOW_STEP).sum())


def render_pixels(scene, settings, path):
    scene.render.filepath = str(path)
    with temporary(settings + [(scene.render.image_settings, 'file_format', 'PNG')]):
        bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(path))
    pixels = np.array(image.pixels[:]).reshape(-1, 4)[:, :3] * 255
    bpy.data.images.remove(image)
    return pixels


def mist_casts(scene):
    """Adds a mist card as an asset's author makes one, drawn Blended with its Shadow off, and reports whether it would
    cast a shadow in a film"""
    material = bpy.data.materials.new('Draft check mist')
    material.surface_render_method = 'BLENDED'
    mesh = bpy.data.meshes.new('Draft check mist')
    mesh.from_pydata([(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0)], [], [(0, 1, 2, 3)])
    mesh.materials.append(material)
    mist = bpy.data.objects.new('Draft check mist', mesh)
    mist.visible_shadow = False
    scene.collection.objects.link(mist)
    with temporary(engine_settings(scene, 'eevee', PRESETS['final']['eevee'], WIDTH, HEIGHT)):
        casts = mist.visible_shadow
    bpy.data.objects.remove(mist, do_unlink=True)
    return casts

main()
