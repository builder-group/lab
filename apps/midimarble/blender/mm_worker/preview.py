"""`preview_frame`: an Eevee frame plus a flat object ID image for picking objects in the app. `preview_clip`: an
agent's clip, a few seconds of frames for a contact sheet.

The ID image is a Workbench render with flat object colors and antialiasing off. Every skin of a managed
holder, and every wall text, gets a unique color for the render only; `ids` maps each `#rrggbb` to its `mm_id`. Pixels of
other colors belong to unmanaged objects or the background.

A clip renders in this worker, where the scene and its shaders already are, as one animation render, which keeps
Blender's render scene and Eevee's shadow maps between its frames. It is the film's look at a cheaper tier
(`CLIP_SAMPLES`, without ray tracing and fast GI): lights, shadows, glow, Bloom, fog, reactions and Text, a little
grainier. Blender's viewport render (`render.opengl`) would be cheaper still, but it needs a window: background
Blender has no OpenGL context for it. On Bad Times a 3 s clip, 23 frames at 360 px, takes about 2 s.
"""
import colorsys
import math
import shutil
import time
from contextlib import contextmanager
from pathlib import Path

import bpy

from . import decor_effects
from .util import MANAGED_COLLECTION, WorkerError, find_collection, srgb_to_linear

KEEP_PREVIEWS = 8
# An agent's clip: where its frames go, how many clips stay, its most frames (the app's CLIP_MAX_FRAMES) and its tier.
# Eevee's time goes mostly by samples, the sun's soft shadow re-rendering its shadow maps for each, not by pixels
CLIP_FOLDER = '.cache/clip-frames'
KEEP_CLIPS = 3
CLIP_MAX_FRAMES = 30
CLIP_SAMPLES = 4
CLIP_JPEG_QUALITY = 85


def preview_frame(project_dir, args):
    from . import render, screen  # render imports `temporary` from here

    scene = bpy.context.scene
    if scene.camera is None:
        raise WorkerError('NO_CAMERA', 'The scene has no active camera')
    seconds = float(args.get('time', 0.0))
    width = int(args.get('width', 540))
    if not 16 <= width <= 4096:
        raise WorkerError('INVALID_ARGS', 'Preview width must be between 16 and 4096')
    engine = args.get('engine', 'eevee')
    if engine != 'eevee':
        raise WorkerError('INVALID_ARGS', 'Only the eevee preview engine is supported')
    height = max(1, round(width * scene.render.resolution_y / scene.render.resolution_x))
    folder = Path(project_dir) / 'renders'
    folder.mkdir(parents=True, exist_ok=True)
    stamp = str(int(time.time() * 1000))
    image_path = folder / ('preview-' + stamp + '.png')
    id_path = folder / ('preview-' + stamp + '.ids.png')

    fps = scene.render.fps / scene.render.fps_base
    frame_float = seconds * fps
    frame = math.floor(frame_float)
    previous_frame = scene.frame_current
    scene.frame_set(frame, subframe=frame_float - frame)
    try:
        began = time.perf_counter()
        with temporary([
            (scene.render, 'resolution_x', width),
            (scene.render, 'resolution_y', height),
            (scene.render, 'resolution_percentage', 100),
            (scene.render, 'filepath', str(image_path)),
            (scene.render, 'engine', 'BLENDER_EEVEE'),
            (scene.render.image_settings, 'file_format', 'PNG'),
            (scene.render.image_settings, 'color_mode', 'RGBA'),
            (scene.eevee, 'taa_render_samples', min(scene.eevee.taa_render_samples, 16)),
            # The film's shadows (`render.shadowless`)
            *render.no_unseen_shadows(scene),
        ]):
            bpy.ops.render.render(write_still=True)
            screen.lay_over(scene, image_path)
        render_ms = (time.perf_counter() - began) * 1000
        began = time.perf_counter()
        ids = render_ids(scene, id_path, width, height)
        id_ms = (time.perf_counter() - began) * 1000
    finally:
        scene.frame_set(previous_frame)
    prune(folder)
    return {
        'path': str(image_path),
        'idPath': str(id_path),
        'ids': ids,
        'width': width,
        'height': height,
        'time': seconds,
        'frame': frame_float,
        'renderMs': round(render_ms, 1),
        'idMs': round(id_ms, 1),
    }


def preview_clip(project_dir, args):
    """`preview_clip {times, width}`: the film's frames at `times` (seconds, at most `CLIP_MAX_FRAMES`) as JPEG files,
    with Text on the screen laid over, each at its scene frame. Frames evenly spaced render as one animation render."""
    from . import render, screen  # render imports `temporary` from here

    scene = bpy.context.scene
    if scene.camera is None:
        raise WorkerError('NO_CAMERA', 'The scene has no active camera')
    times = args.get('times')
    if (not isinstance(times, list) or not 1 <= len(times) <= CLIP_MAX_FRAMES
            or not all(isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0 for value in times)):
        raise WorkerError('INVALID_ARGS', 'preview_clip needs 1 to %d times of 0 seconds or more' % CLIP_MAX_FRAMES)
    width = int(args.get('width', 360))
    if not 16 <= width <= 1080:
        raise WorkerError('INVALID_ARGS', 'Clip width must be between 16 and 1080')
    height = max(2, round(width * scene.render.resolution_y / scene.render.resolution_x / 2) * 2)
    fps = scene.render.fps / scene.render.fps_base
    frames = sorted({round(value * fps) for value in times})
    root = Path(project_dir) / CLIP_FOLDER
    folder = root / str(int(time.time() * 1000))
    folder.mkdir(parents=True, exist_ok=True)
    settings = render.engine_settings(scene, 'eevee', CLIP_SAMPLES, width, height) + [
        (scene.render.image_settings, 'file_format', 'JPEG'), (scene.render.image_settings, 'quality', CLIP_JPEG_QUALITY),
        (scene.eevee, 'use_raytracing', False), (scene.eevee, 'use_fast_gi', False),
        (scene.render, 'filepath', str(folder / '#####')), (scene.render, 'use_file_extension', True),
        (scene.render, 'use_overwrite', True), (scene.render, 'use_placeholder', False)]
    previous = scene.frame_current
    began = time.perf_counter()
    try:
        with temporary(settings):
            for first, last, step in even_runs(frames):
                with temporary([(scene, 'frame_start', first), (scene, 'frame_end', last), (scene, 'frame_step', step)]):
                    bpy.ops.render.render(animation=True)
            for frame in frames:
                screen.lay_over(scene, clip_frame(folder, frame), frame)
    finally:
        scene.frame_set(previous)
    render_ms = (time.perf_counter() - began) * 1000
    for old in sorted((path for path in root.iterdir() if path.is_dir()), key=lambda path: path.name)[:-KEEP_CLIPS]:
        shutil.rmtree(old, ignore_errors=True)
    shown = [{'path': str(clip_frame(folder, frame)), 'time': frame / fps} for frame in frames if clip_frame(folder, frame).is_file()]
    return {'frames': shown, 'width': width, 'height': height, 'renderMs': round(render_ms, 1)}


def even_runs(frames):
    """`(first, last, step)` runs of sorted frames, each evenly spaced"""
    runs = []
    for frame in frames:
        if runs:
            first, last, step = runs[-1]
            if first == last or frame - last == step:
                runs[-1] = (first, frame, frame - last)
                continue
        runs.append((frame, frame, 1))
    return runs


def clip_frame(folder, frame):
    return Path(folder) / ('%05d.jpg' % frame)


def render_ids(scene, id_path, width, height):
    managed = find_collection(MANAGED_COLLECTION)
    holders = [obj for obj in (managed.all_objects if managed else []) if obj.get('mm_id') is not None and obj.parent is None]
    ids, colors = {}, {}
    for index, holder in enumerate(sorted(holders, key=lambda obj: obj['mm_id'])):
        srgb = id_color(index)
        key = '#%02x%02x%02x' % srgb
        ids[key] = holder['mm_id']
        colors[holder] = (*[srgb_to_linear(channel / 255) for channel in srgb], 1.0)
    # Each object takes its top parent's color; wall text has no holder, so the object itself carries the ID. One walk
    # up per object: `children` scans every object in the file, which took 1.5 s in a scene of 4,600
    overrides = []
    for obj in scene.objects:
        top = obj
        while top.parent is not None:
            top = top.parent
        if top in colors:
            overrides.append((obj, 'color', colors[top]))
    shading = scene.display.shading
    settings = [
        (scene.render, 'resolution_x', width),
        (scene.render, 'resolution_y', height),
        (scene.render, 'resolution_percentage', 100),
        (scene.render, 'filepath', str(id_path)),
        (scene.render, 'engine', 'BLENDER_WORKBENCH'),
        (scene.render, 'film_transparent', True),
        (scene.render, 'dither_intensity', 0.0),
        (scene.render.image_settings, 'file_format', 'PNG'),
        (scene.render.image_settings, 'color_mode', 'RGBA'),
        (scene.render.image_settings, 'color_depth', '8'),
        (scene.display, 'render_aa', 'OFF'),
        (shading, 'light', 'FLAT'),
        (shading, 'color_type', 'OBJECT'),
        (shading, 'show_shadows', False),
        (shading, 'show_cavity', False),
        (shading, 'show_object_outline', False),
        (shading, 'show_specular_highlight', False),
        (shading, 'show_xray', False),
        (scene.view_settings, 'view_transform', 'Standard'),
        (scene.view_settings, 'look', 'None'),
        (scene.view_settings, 'exposure', 0.0),
        (scene.view_settings, 'gamma', 1.0),
        (scene.view_settings, 'use_curve_mapping', False),
        (scene.render, 'use_compositing', False),
        *decor_effects.id_pass_settings(managed),
        *overrides,
    ]
    with temporary(settings):
        bpy.ops.render.render(write_still=True)
    return ids


def id_color(index):
    """Well separated saturated colors; never gray, so they never match the white default object color"""
    hue = (index * 0.6180339887) % 1.0
    value = 0.95 if (index // 7) % 2 == 0 else 0.7
    red, green, blue = colorsys.hsv_to_rgb(hue, 0.85, value)
    return round(red * 255), round(green * 255), round(blue * 255)


@contextmanager
def temporary(settings):
    """Applies attribute values for the duration of a render and restores them afterward"""
    previous = []
    try:
        for owner, name, value in settings:
            try:
                old = getattr(owner, name)
                if hasattr(old, '__len__') and not isinstance(old, str):
                    old = tuple(old)
                setattr(owner, name, value)
                previous.append((owner, name, old))
            except (AttributeError, TypeError, ValueError):
                # Some color management values differ between OpenColorIO configs; skip what this build lacks
                pass
        yield
    finally:
        for owner, name, old in reversed(previous):
            try:
                setattr(owner, name, old)
            except (AttributeError, TypeError, ValueError):
                pass


def prune(folder):
    previews = sorted(path for path in folder.glob('preview-*.png') if not path.name.endswith('.ids.png'))
    for path in previews[:-KEEP_PREVIEWS]:
        path.unlink(missing_ok=True)
        path.with_name(path.stem + '.ids.png').unlink(missing_ok=True)
