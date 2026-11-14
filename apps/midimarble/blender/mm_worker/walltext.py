"""Text: native Blender text objects from `TSceneDescription.wallTexts`, on the wall or on the screen.

Each Text is a FONT object tagged `mm_role = 'text'` and its Decor key as `mm_id`. On the wall it is in
MidiMarble's Text collection, centered on its wall position, raised toward the camera by its extrusion and turned by its wall
angle. The text is app-owned: re-applying updates it while it still holds what the app last wrote (`mm_written`). A
text the user edited or moved in Blender, or marked `mm_link = 'unlinked'`, is left alone; when its Text is removed in
the app, one on the wall moves to `Removed in MidiMarble` and one on the screen stays there, instead of being deleted.

Fonts: `font` names a loaded Blender font (the built-in one is `Bfont Regular`) or a font file, package-relative
or absolute. Font files are packed so the scene keeps them.

Timing: optional `in` and `out` seconds show a title only inside its range. The object property `mm_visible` fades
from 0 to 1 over `FADE` seconds after `in` and back to 0 over the `FADE` seconds before `out`; the title material
mixes to transparent by it, and `hide_render` keeps the title out of renders and the ID pass while it is hidden.

Place: a Text without a `style` is on the wall, as above. One with a style (`caption`, `songName`, `endCard`) is on the
screen: it lives in the screen scene and the compositor lays it over the film (`screen.py`). Its `size` is the letter
height as a share of the frame height, and it has no extrusion.
"""
import hashlib
import json
import math
from pathlib import Path

import bpy
from mathutils import Matrix

from . import anim, screen, themes
from .util import OWNER, TEXT_COLLECTION, WorkerError, ensure_collection, finite, link_only_to, parse_color, resolve_package_path, tag

TEXT_ROLE = 'text'
BUILTIN_FONT = 'Bfont Regular'
# The built-in font is thin and reads faint on the wall, so a title without its own font draws in a bold rounded one,
# the app's look frame's too; with none of them on the machine the built-in letters are thickened by `BOLD_OFFSET` of their size
BOLD_FONTS = ('/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf')
BOLD_OFFSET = 0.03
# Gap between the back of the letters and the wall plane so they never z-fight with it
WALL_GAP = 0.0002
# How far a Text stands out of the wall, in meters; a bevel on it catches the light and the relief casts its soft shadow
TITLE_RELIEF = 0.004
# Glow of a Text on the wall on top of the light it takes: the themes darken the film, and a white title would read gray
WALL_GLOW = 1.2
# Seconds a timed title takes to fade in after its `in` time and out before its `out` time
FADE = 0.25
VISIBLE_PROPERTY = 'mm_visible'
TIMING_PATHS = ('["%s"]' % VISIBLE_PROPERTY, 'hide_render')
SCREEN_STYLES = screen.STYLES
SCREEN_PROPERTY = screen.STYLE_PROPERTY
SCREEN_FONT_SCALE = screen.FONT_SCALE


def is_text(obj):
    return obj.get('mm_owner') == OWNER and obj.get('mm_role') == TEXT_ROLE and obj.type == 'FONT'


def text_objects(managed):
    """Every Text the app wrote: the ones on the wall under `managed` and the ones on the screen"""
    return [obj for obj in (managed.all_objects if managed else []) if is_text(obj)] + screen.texts()


def apply_texts(project_dir, texts, managed, detached_collection, fps=30.0, duration=None):
    report = {'created': [], 'updated': [], 'skipped': [], 'removed': []}
    existing = {obj['mm_id']: obj for obj in text_objects(managed)}
    for entry in texts or []:
        mm_id = entry.get('id')
        if not isinstance(mm_id, str) or not mm_id:
            raise WorkerError('INVALID_DESCRIPTION', 'Wall text needs an id')
        obj = existing.pop(mm_id, None)
        if obj is not None and link_state(obj) == 'unlinked':
            report['skipped'].append(mm_id)
            continue
        created = obj is None
        # On the wall it is in the film's scene, on the screen in the screen's
        home = screen.collection(True) if screen.is_screen_entry(entry) else ensure_collection(TEXT_COLLECTION)
        if created:
            data = bpy.data.curves.new(entry.get('text') or mm_id, 'FONT')
            obj = bpy.data.objects.new(entry.get('text') or mm_id, data)
            home.objects.link(obj)
            tag(obj, mm_id, TEXT_ROLE)
        elif obj.name not in home.objects:
            for other in list(obj.users_collection):
                other.objects.unlink(obj)
            home.objects.link(obj)
        write_text(project_dir, obj, entry)
        write_timing(obj, entry, fps, duration)
        for part in screen.write_parts(obj, bool(entry.get('plate'))) if screen.is_screen_entry(entry) else []:
            write_timing(part, entry, fps, duration)
        report['created' if created else 'updated'].append(mm_id)
    for mm_id, obj in existing.items():
        if link_state(obj) == 'unlinked':
            # Changed in Blender, so it is the person's: kept in Removed in MidiMarble, which no film draws. One on the
            # screen leaves the screen's scene, where it would show over every frame, and the parts the app built go.
            if obj.get(SCREEN_PROPERTY) is not None:
                screen.remove_parts(obj)
                for other in list(obj.users_collection):
                    other.objects.unlink(obj)
            link_only_to(obj, detached_collection(), remove_from=managed)
        else:
            screen.remove_parts(obj)
            data = obj.data
            bpy.data.objects.remove(obj)
            if data is not None and data.users == 0:
                bpy.data.curves.remove(data)
        report['removed'].append(mm_id)
    return report


def write_text(project_dir, obj, entry):
    data = obj.data
    size = finite(entry.get('size', 0.03), 'size')
    style = entry.get('style') if screen.is_screen_entry(entry) else None
    data.body = str(entry.get('text') or '')
    if style is not None:
        # Unit letters the screen scales (`screen.place`); `size` is a share of the frame height
        data.size = 1.0
        data.extrude = 0.0
        data.bevel_depth = 0.0
        obj[SCREEN_PROPERTY] = style
        obj[screen.SIZE_PROPERTY] = max(size, 1e-3)
    else:
        data.size = max(size, 1e-4)
        # Extrusion grows both ways from the text plane, so half the relief each way
        data.extrude = TITLE_RELIEF / 2
        data.bevel_depth = min(TITLE_RELIEF * 0.12, size * 0.01)
        leave_screen(obj)
    data.bevel_resolution = 2
    data.align_x = 'CENTER'
    data.align_y = 'CENTER'
    font = resolve_font(project_dir, entry.get('font'))
    if font is not None:
        data.font = font
    data.offset = BOLD_OFFSET * data.size if font is not None and font.name == BUILTIN_FONT else 0.0
    color = entry.get('color') or '#1d1d1f'
    if style is not None:
        # The screen paints it once the film's look is set (`screen.attach`)
        obj[screen.COLOR_PROPERTY] = color
    elif len(data.materials):
        data.materials[0] = wall_text_material(color)
    else:
        data.materials.append(wall_text_material(color))
    position = entry.get('position') or {'x': 0.0, 'y': 0.0}
    angle = finite(entry.get('angle', 0.0), 'angle')
    if style is None:
        # Text local +Z points at the camera (-Y), local +Y up the wall; the wall angle turns it in the wall plane
        obj.matrix_basis = (
            Matrix.Translation((finite(position['x'], 'x'), -(TITLE_RELIEF / 2 + WALL_GAP), finite(position['y'], 'y')))
            @ Matrix.Rotation(-angle, 4, 'Y')
            @ Matrix.Rotation(math.pi / 2, 4, 'X')
        )
    label = str(entry.get('text') or '').strip()[:48]
    if label and obj.name != label and not obj.name.startswith(label + '.'):
        obj.name = label
    obj['mm_written'] = signature(obj)


def leave_screen(obj):
    """Turns a Text on the screen back into one on the wall: no parts, no screen tags"""
    if SCREEN_PROPERTY not in obj:
        return
    screen.remove_parts(obj)
    obj.scale = (1.0, 1.0, 1.0)
    for name in (SCREEN_PROPERTY, screen.SIZE_PROPERTY, screen.COLOR_PROPERTY):
        if name in obj:
            del obj[name]


def attach_screen_texts(scene):
    """
    Lays the Texts on the screen over the film, once the studio has set its frame, look and compositor. One edited or
    moved in Blender keeps its place and color. Returns how many the screen shows.
    """
    ours = [obj for obj in screen.texts() if link_state(obj) == 'linked']
    # Placing and painting them changes what `signature` reads, so what counts as written is set again after
    count = screen.attach(scene, ours)
    for obj in ours:
        obj['mm_written'] = signature(obj)
    return count


def wall_text_material(color):
    """A wall Text's color, lit like the pieces, that mixes to transparent by the object's `mm_visible`; shared per color"""
    def build(material):
        linear = parse_color(color)
        material.diffuse_color = linear
        tree = material.node_tree
        principled = themes._principled(material)
        themes._set(principled, 'Base Color', linear)
        themes._set(principled, 'Roughness', 0.38)
        themes._set(principled, 'Emission Color', linear)
        themes._set(principled, 'Emission Strength', WALL_GLOW)
        output = next(node for node in tree.nodes if node.type == 'OUTPUT_MATERIAL')
        transparent = tree.nodes.new('ShaderNodeBsdfTransparent')
        mix = tree.nodes.new('ShaderNodeMixShader')
        visible = tree.nodes.new('ShaderNodeAttribute')
        visible.attribute_type = 'OBJECT'
        visible.attribute_name = VISIBLE_PROPERTY
        tree.links.new(visible.outputs['Fac'], mix.inputs['Fac'])
        tree.links.new(transparent.outputs['BSDF'], mix.inputs[1])
        tree.links.new(principled.outputs[0], mix.inputs[2])
        tree.links.new(mix.outputs['Shader'], output.inputs['Surface'])
    return themes._shared('MM · title ' + color, build)


def title_range(entry, duration):
    """`(start, end)` seconds of a timed title, or None when it shows for the whole film"""
    start = entry.get('in')
    end = entry.get('out')
    start = max(0.0, finite(start, 'in')) if start is not None else 0.0
    end = finite(end, 'out') if end is not None else None
    if start <= 0.0 and (end is None or (duration is not None and end >= duration)):
        return None
    if end is None:
        end = float('inf')
    return start, max(start, end)


def write_timing(obj, entry, fps, duration):
    """Keys `mm_visible` and `hide_render` for a timed title, or clears them for a title shown throughout"""
    anim.clear_channels(obj, TIMING_PATHS)
    obj[VISIBLE_PROPERTY] = 1.0
    obj.hide_render = False
    span = title_range(entry, duration)
    if span is None:
        return
    start, end = span
    fade = min(FADE, (end - start) / 2) if math.isfinite(end) else FADE
    times, values = [], []
    if start > 0.0:
        times += [start, start + fade]
        values += [0.0, 1.0]
    if math.isfinite(end):
        times += [end - fade, end]
        values += [1.0, 0.0]
    channelbag = anim.ensure_channelbag(obj)
    anim.write_fcurve(channelbag, TIMING_PATHS[0], 0, [time * fps for time in times], values)
    # Hidden before `in` and from `out` on, so the ID pass cannot pick a title the film does not show
    hidden_times, hidden_values = [0.0], [1.0 if start > 0.0 else 0.0]
    if start > 0.0:
        hidden_times.append(start)
        hidden_values.append(0.0)
    if math.isfinite(end):
        hidden_times.append(end)
        hidden_values.append(1.0)
    curve = anim.write_fcurve(channelbag, TIMING_PATHS[1], 0, [time * fps for time in hidden_times], hidden_values)
    for point in curve.keyframe_points:
        point.interpolation = 'CONSTANT'
    obj[VISIBLE_PROPERTY] = values[0] if start > 0.0 else 1.0
    obj.hide_render = start > 0.0


def resolve_font(project_dir, name):
    if not isinstance(name, str) or not name or name == BUILTIN_FONT:
        name = next((path for path in BOLD_FONTS if Path(path).is_file()), BUILTIN_FONT)
    font = bpy.data.fonts.get(name)
    if font is not None:
        return font
    path = None
    candidate = Path(name)
    if candidate.suffix.lower() in ('.ttf', '.otf', '.ttc', '.woff', '.woff2', '.pfb'):
        try:
            path = candidate if candidate.is_absolute() else resolve_package_path(project_dir, name)
        except WorkerError:
            path = None
    if path is not None and path.is_file():
        font = bpy.data.fonts.load(str(path), check_existing=True)
        if font.packed_file is None:
            font.pack()
        return font
    # Unknown family names fall back to Blender's built-in font
    return bpy.data.fonts.get(BUILTIN_FONT) or bpy.data.fonts.load('<builtin>')


def signature(obj):
    data = obj.data
    # On the screen its style, size and color count too: the screen places and paints it from them
    style = obj.get(SCREEN_PROPERTY)
    placement = [round(value, 6) for value in (*obj.location, *obj.rotation_euler, *obj.scale)]
    if style:
        placement += [style, round(float(obj.get(screen.SIZE_PROPERTY, 0.0)), 6), obj.get(screen.COLOR_PROPERTY)]
    values = [
        placement,
        data.body, round(data.size, 6), round(data.extrude, 6), round(data.bevel_depth, 6), round(data.offset, 6),
        data.font.name if data.font else None,
        [material.name if material else None for material in data.materials],
        data.align_x, data.align_y,
    ]
    return hashlib.sha1(json.dumps(values).encode()).hexdigest()[:16]


def link_state(obj):
    if obj.get('mm_link') == 'unlinked':
        return 'unlinked'
    written = obj.get('mm_written')
    if written is not None and written != signature(obj):
        return 'unlinked'
    return 'linked'


def inspect(managed):
    return [
        {'mmId': obj['mm_id'], 'name': obj.name, 'text': obj.data.body, 'link': link_state(obj)}
        for obj in text_objects(managed)
    ]
