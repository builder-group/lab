"""Where a Draft frame's time goes, on a real film: one change at a time against the film as the job renders it.

Applies the package's `.cache/scene.json` as the app does (write it first with the app or with the package's own
project and `buildSceneDescription`), saves the scene and opens the copy as a film job does, then renders the same frames
spread over the film with the Draft preset's settings once per variant, as one animation render the way the job's runs
of `CHUNK_FRAMES` are. Each variant changes one thing: a Decor item kind hidden, see-through objects without their
shadow or drawn Dithered, Bloom or the compositor off, a light's shadow or jitter off, an Eevee feature off. Prints
seconds per frame, the scene update (`frame_set`) apart from the render, and what laying screen Text over a frame costs,
and writes it all to `<out>/profile.json` with each variant's frames in `<out>/frames/`.

Nothing here changes the film's look; it is a measuring tool. Keep one Blender of these running at a time.

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/profile_draft.py --
     <package-dir> [--out <dir>] [--frames first:last:step] [--only name,name] [--base name] [--chunk first]
"""
import argparse
import json
import statistics
import sys
import time
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker import render, screen  # noqa: E402
from mm_worker.ops import Worker  # noqa: E402
from mm_worker.preview import temporary  # noqa: E402

SHAPES = ('MESH', 'CURVE', 'FONT', 'SURFACE', 'META')


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(prog='profile_draft')
    parser.add_argument('package')
    parser.add_argument('--out', default=None, help='Defaults to apps/midimarble/.local/profile-draft')
    parser.add_argument('--frames', default=None, help='first:last:step in scene frames; about 11 over the film by default')
    parser.add_argument('--only', default=None, help='Comma-separated variant names to run after `full`')
    parser.add_argument('--base', default=None, help='A variant name every other variant is measured on top of, as a fix would be')
    parser.add_argument('--chunk', type=int, default=None, help='Also render CHUNK_FRAMES consecutive frames from here')
    return parser.parse_args(argv)


def open_as_job(package, out):
    """The scene the app applies, saved and opened again as the film job opens its `scene.blend`"""
    bpy.ops.wm.read_homefile(use_empty=True)
    began = time.perf_counter()
    Worker(package).handle('apply_scene', {'descriptionPath': '.cache/scene.json'})
    applied = time.perf_counter() - began
    blend = out / 'scene.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(blend), copy=True, relative_remap=True, compress=False)
    bpy.ops.wm.open_mainfile(filepath=str(blend))
    return applied


def film_scene():
    return next(scene for scene in bpy.data.scenes if scene.name != screen.SCENE)


def draft_settings(scene):
    preset = render.PRESETS['draft']
    width, height = render.preset_size(scene, preset['short'])
    settings = render.engine_settings(scene, preset['engine'], preset['eevee'], width, height)
    if preset.get('frames') == 'jpg':
        settings += [(scene.render.image_settings, 'file_format', 'JPEG'), (scene.render.image_settings, 'quality', 92)]
    return settings, (width, height)


def subtree(root):
    return [root, *root.children_recursive]


def decor_kinds(scene, package):
    """Decor items grouped by what they are (asset file or built-in item), each with its objects"""
    description = json.loads((package / '.cache' / 'scene.json').read_text())
    kinds = {}
    roots = {obj.get('mm_id'): obj for obj in scene.objects if obj.get('mm_role') == 'decor'}
    for item in description.get('decor') or []:
        root = roots.get(item['id'])
        if root is None:
            continue
        kind = Path(item['assetPath']).parent.name if item.get('assetPath') else item.get('item') or item['id']
        kinds.setdefault(kind, []).extend(subtree(root))
    return kinds


def see_through(scene):
    """Objects drawn Blended that the camera sees and that cast a shadow in the Draft"""
    return [obj for obj in scene.objects if obj.type in SHAPES and not obj.hide_render and obj.visible_camera
            and obj.visible_shadow and obj.get('mm_role') != 'studio.wall'
            and any(slot.material is not None and slot.material.surface_render_method == 'BLENDED' for slot in obj.material_slots)]


def variants(scene, package):
    """(name, settings) pairs, each one change from the film"""
    found = [('full', [])]
    for kind, objects in decor_kinds(scene, package).items():
        found.append(('hide decor %s (%d obj)' % (kind, len(objects)), [(obj, 'hide_render', True) for obj in objects]))
    blended = see_through(scene)
    if blended:
        found.append(('see-through: shadow off (%d obj)' % len(blended), [(obj, 'visible_shadow', False) for obj in blended]))
        materials = {slot.material for obj in blended for slot in obj.material_slots if slot.material is not None}
        found.append(('see-through: Dithered', [(material, 'surface_render_method', 'DITHERED') for material in materials]))
    tree = scene.compositing_node_group
    glare = tree.nodes.get('Bloom') if tree is not None else None
    if glare is not None:
        found.append(('Bloom 0', [(glare.inputs['Strength'], 'default_value', 0.0)]))
        found.append(('Bloom node muted', [(glare, 'mute', True)]))
    found.append(('compositor off', [(scene.render, 'use_compositing', False)]))
    lights = [obj for obj in scene.objects if obj.type == 'LIGHT' and not obj.hide_render and obj.data.use_shadow]
    for light in lights:
        found.append(('%s: shadow off' % light.name, [(light.data, 'use_shadow', False)]))
        if getattr(light.data, 'use_shadow_jitter', False):
            found.append(('%s: jitter off' % light.name, [(light.data, 'use_shadow_jitter', False)]))
    found.append(('no shadows at all', [(light.data, 'use_shadow', False) for light in lights]))
    eevee = scene.eevee
    found.append(('ray tracing off', [(eevee, 'use_raytracing', False)]))
    found.append(('fast GI off', [(eevee, 'use_fast_gi', False)]))
    found.append(('shadow rays 1, steps 4', [(eevee, 'shadow_ray_count', 1), (eevee, 'shadow_step_count', 4)]))
    if scene.camera.data.dof.use_dof:
        found.append(('depth of field off', [(scene.camera.data.dof, 'use_dof', False)]))
    found.append(('4 samples', [(eevee, 'taa_render_samples', 4)]))
    return found


def frames_of(scene, spec):
    if spec:
        first, last, step = (int(part) for part in spec.split(':'))
    else:
        step = max(1, (scene.frame_end - scene.frame_start) // 10)
        first, last = scene.frame_start + 5, scene.frame_end
    return list(range(first, last + 1, step))


def animate(scene, frames, path):
    """Renders `frames` (evenly spaced) as one animation render; returns seconds per frame between frames written,
    the first frame's seconds and the render time of each frame from its pre to its post handler"""
    marks = {'pre': [], 'post': [], 'write': []}

    def mark(kind):
        return lambda *_: marks[kind].append(time.perf_counter())

    handlers = [(bpy.app.handlers.render_pre, mark('pre')), (bpy.app.handlers.render_post, mark('post')),
                (bpy.app.handlers.render_write, mark('write'))]
    for collection, handler in handlers:
        collection.append(handler)
    step = frames[1] - frames[0] if len(frames) > 1 else 1
    began = time.perf_counter()
    try:
        with temporary([(scene, 'frame_start', frames[0]), (scene, 'frame_end', frames[-1]), (scene, 'frame_step', step),
                        (scene.render, 'filepath', str(path)), (scene.render, 'use_file_extension', True),
                        (scene.render, 'use_overwrite', True), (scene.render, 'use_placeholder', False)]):
            bpy.ops.render.render(animation=True)
    finally:
        for collection, handler in handlers:
            collection.remove(handler)
    writes = marks['write']
    between = [later - earlier for earlier, later in zip(writes, writes[1:])]
    renders = [post - pre for pre, post in zip(marks['pre'], marks['post'])]
    return {
        'perFrame': statistics.mean(between) if between else None,
        'first': writes[0] - began if writes else None,
        'render': statistics.mean(renders[1:]) if len(renders) > 1 else None,
        'frames': between,
    }


def scene_update(scene, frames):
    """Seconds to evaluate the scene at each frame from the one before, as `frame_set` does"""
    times = []
    for frame in frames:
        began = time.perf_counter()
        scene.frame_set(frame)
        times.append(time.perf_counter() - began)
    return statistics.mean(times)


def text_overlay(scene, frames, folder):
    """Seconds `screen.lay_over` adds to a Draft frame a Text shows in, and to one it doesn't"""
    shown, hidden = [], []
    for frame in frames:
        scene.frame_set(frame)
        path = folder / ('text-%05d.jpg' % frame)
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        began = time.perf_counter()
        is_shown = screen.lay_over(scene, path, frame)
        (shown if is_shown else hidden).append(time.perf_counter() - began)
    return shown, hidden


def main():
    args = parse_args()
    package = Path(args.package).resolve()
    out = Path(args.out).resolve() if args.out else Path(__file__).resolve().parents[2] / '.local' / 'profile-draft'
    (out / 'frames').mkdir(parents=True, exist_ok=True)
    applied = open_as_job(package, out)
    scene = film_scene()
    settings, size = draft_settings(scene)
    frames = frames_of(scene, args.frames)
    rows = []
    found = variants(scene, package)
    base = []
    if args.base:
        name, base = next(entry for entry in found if entry[0].startswith(args.base))
        found = [entry for entry in found if entry[0] != name]
        print('Every variant on top of: %s' % name)
    if args.only:
        wanted = {name.strip() for name in args.only.split(',')}
        found = [entry for entry in found if entry[0] == 'full' or any(entry[0].startswith(name) for name in wanted)]
    print('Draft %dx%d, %d samples, frames %s; apply_scene %.2f s' % (size[0], size[1], render.PRESETS['draft']['eevee'], frames, applied))
    print('Objects %d, lights %s, see-through casters %d' % (
        len(scene.objects), [(obj.name, obj.data.type, obj.data.use_shadow, getattr(obj.data, 'use_shadow_jitter', None))
                             for obj in scene.objects if obj.type == 'LIGHT' and not obj.hide_render], len(see_through(scene))))
    with temporary(settings + base):
        # Shaders compile once per process; a still first keeps that out of every variant
        scene.frame_set(frames[0])
        scene.render.filepath = str(out / 'frames' / 'warm-up.jpg')
        began = time.perf_counter()
        bpy.ops.render.render(write_still=True)
        print('warm-up still %.2f s' % (time.perf_counter() - began))
        for name, changes in found:
            slug = ''.join(char if char.isalnum() else '-' for char in name.split(' (')[0]).strip('-')
            with temporary(changes):
                update = scene_update(scene, frames)
                timing = animate(scene, frames, out / 'frames' / (slug + '-#####'))
            rows.append({'variant': name, 'perFrame': timing['perFrame'], 'render': timing['render'], 'update': update,
                         'first': timing['first'], 'frames': timing['frames']})
            print('%-40s %6.2f s/frame  (render %.2f, scene update %.3f, first %.2f)' % (
                name, timing['perFrame'], timing['render'] or 0, update, timing['first'] or 0), flush=True)
        chunk = None
        if args.chunk is not None:
            consecutive = list(range(args.chunk, args.chunk + render.CHUNK_FRAMES))
            chunk = animate(scene, consecutive, out / 'frames' / 'chunk-#####')
            print('%-40s %6.2f s/frame  (render %.2f, first %.2f)' % (
                'full, %d consecutive from %d' % (len(consecutive), args.chunk), chunk['perFrame'], chunk['render'] or 0, chunk['first']))
        shown, hidden = text_overlay(scene, frames[:4], out / 'frames')
    full = rows[0]['perFrame']
    print('\n%-40s %8s %8s %8s' % ('variant', 's/frame', 'saved', 'update'))
    for row in rows:
        print('%-40s %8.2f %+8.2f %8.3f' % (row['variant'], row['perFrame'], row['perFrame'] - full, row['update']))
    print('screen Text laid over: %s s where shown, %s s where not' % (
        ['%.2f' % value for value in shown], ['%.3f' % value for value in hidden]))
    (out / 'profile.json').write_text(json.dumps({
        'package': str(package), 'size': size, 'frames': frames, 'applySeconds': applied, 'rows': rows, 'chunk': chunk,
        'textShown': shown, 'textHidden': hidden}, indent=1))


main()
