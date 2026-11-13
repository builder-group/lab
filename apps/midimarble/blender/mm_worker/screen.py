"""The screen: Text that lies flat over the film, like Unity's Screen Space - Overlay canvas.

Text on the screen lives in its own scene, `MidiMarble · screen`, under an orthographic camera with no depth of field, no
light and no world: ordinary Blender Text objects a person can edit and a Trigger can drive. The film scene's compositor
lays that scene over the finished picture with an Alpha Over, after bloom, so depth of field, bloom and the scene's light
never touch it, and a preview frame, a Draft and a Final all show it the same. The screen renders with Eevee at a few
samples whatever engine the film uses, so it costs about a tenth of a second a frame; with no Text on the screen the
compositor has no screen nodes and the film costs what it did.

A Text's `style` says where it sits: `caption` near the top, `songName` in the upper third, `endCard` centered. Its `size`
is its letter height as a share of the frame height; the letters draw at `FONT_SCALE` times that. Behind plain letters sit
a thin dark outline and a soft shadow, behind a Text with a plate a soft dark box and a shadow. Those parts are children
that share the Text's own letters (linked data, a Geometry Nodes outline and box), so editing the Text in Blender keeps
them right.

A Text reads in exactly its color whatever the theme: the film's view transform, look and exposure change every color
the compositor hands them, so `picture_light` finds the light that comes out of them as the Text's color.
"""
import tempfile
from pathlib import Path

import bpy

from . import themes
from .util import OWNER, parse_color

SCENE = 'MidiMarble · screen'
CAMERA = 'MidiMarble · screen camera'
STYLES = ('caption', 'songName', 'endCard')
STYLE_PROPERTY = 'mm_screen'
SIZE_PROPERTY = 'mm_screen_size'
PART_ROLE = 'text-part'
VISIBLE_PROPERTY = 'mm_visible'
# Height of a Text's center above the frame center, as a share of the half frame height; the app's look frame draws them at
# the same heights (`SCREEN_TITLE_HEIGHT`). A caption sits a tenth of the frame from its top, as the reference's section titles do
HEIGHTS = {'caption': 0.8, 'songName': 0.3, 'endCard': 0.0}
# Font size over letter height, the same in the app's look frame
FONT_SCALE = 1.4
# The camera's frame is 2 units along its longer side, so the half frame height is 1 in a portrait film
ORTHO_SCALE = 2.0
SAMPLES = 16
# In units of the font size: outline width and shadow drop of plain letters, and a plate's padding and its letters' drop
OUTLINE = 1 / 18
DROP = 1 / 14
PLATE_PADDING = 1 / 3
PLATE_DROP = 1 / 24
# How dark each reads on the finished picture, 0 to 1. The compositor blends light, not picture values, so `material` turns
# each into the share of light it takes away
OUTLINE_ALPHA = 0.55
SHADOW_ALPHA = 0.35
PLATE_ALPHA = 0.28
PICTURE_GAMMA = 2.2
# Blender draws a font smaller than a browser and FreeType draw it at the same size; this makes the letters as tall as in
# the app's look frame
GLYPH_SCALE = 1.125
COLOR_PROPERTY = 'mm_screen_color'
# The most light a Text gives off: pure white only comes out of the view transform at its far end
BRIGHTEST = 48.0
# How many tries `picture_light` takes, and how near the picture's color counts as there (squared distance in Oklab)
PROBES = 24
CLOSE_ENOUGH = 0.0001
OVER_NODE = 'Screen Over'
LAYER_NODE = 'Screen'
GROUP = 'MM · screen'
OUTLINE_GROUP = 'MM · screen outline'
PLATE_GROUP = 'MM · screen plate'


def is_screen_entry(entry):
    return entry.get('style') in STYLES


def screen_scene(create=False):
    scene = bpy.data.scenes.get(SCENE)
    if scene is None and create:
        scene = bpy.data.scenes.new(SCENE)
        scene['mm_owner'] = OWNER
        scene.render.engine = 'BLENDER_EEVEE'
        scene.render.film_transparent = True
        scene.eevee.taa_render_samples = SAMPLES
        scene.world = None
        data = bpy.data.cameras.new(CAMERA)
        data.type = 'ORTHO'
        data.ortho_scale = ORTHO_SCALE
        camera = bpy.data.objects.new(CAMERA, data)
        camera.location = (0.0, 0.0, 10.0)
        camera['mm_owner'] = OWNER
        scene.collection.objects.link(camera)
        scene.camera = camera
    return scene


def collection(create=False):
    """Where Text on the screen lives: the screen scene's own collection, or None while there is no screen"""
    scene = screen_scene(create)
    return scene.collection if scene is not None else None


def texts():
    """The screen's Text objects, without their parts"""
    scene = screen_scene()
    if scene is None:
        return []
    return [obj for obj in scene.collection.objects if obj.type == 'FONT' and obj.get('mm_owner') == OWNER and obj.get('mm_role') == 'text']


def material(name, color, alpha):
    """A flat color no light touches, see-through by `alpha` times the object's `mm_visible`; shared by name"""
    def build(target):
        tree = target.node_tree
        tree.nodes.clear()
        output = tree.nodes.new('ShaderNodeOutputMaterial')
        emission = tree.nodes.new('ShaderNodeEmission')
        emission.inputs['Color'].default_value = color
        transparent = tree.nodes.new('ShaderNodeBsdfTransparent')
        mix = tree.nodes.new('ShaderNodeMixShader')
        visible = tree.nodes.new('ShaderNodeAttribute')
        visible.attribute_type = 'OBJECT'
        visible.attribute_name = VISIBLE_PROPERTY
        opacity = tree.nodes.new('ShaderNodeMath')
        opacity.operation = 'MULTIPLY'
        opacity.inputs[1].default_value = 1.0 - (1.0 - alpha) ** PICTURE_GAMMA
        tree.links.new(visible.outputs['Fac'], opacity.inputs[0])
        tree.links.new(opacity.outputs[0], mix.inputs['Fac'])
        tree.links.new(transparent.outputs['BSDF'], mix.inputs[1])
        tree.links.new(emission.outputs['Emission'], mix.inputs[2])
        tree.links.new(mix.outputs['Shader'], output.inputs['Surface'])
        target.surface_render_method = 'BLENDED'
        target.diffuse_color = (*(min(1.0, channel) for channel in color[:3]), alpha)
    return themes._shared(name, build)


def oklab(linear):
    """A linear sRGB color in Oklab, where equal distances look equally different"""
    red, green, blue = linear
    long = (0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue) ** (1 / 3)
    medium = (0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue) ** (1 / 3)
    short = (0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue) ** (1 / 3)
    return (0.2104542553 * long + 0.7936177850 * medium - 0.0040720468 * short,
            1.9779984951 * long - 2.4285922050 * medium + 0.4505937099 * short,
            0.0259040371 * long + 0.7827717662 * medium - 0.8086757660 * short)


def picture_light(scene, color):
    """
    The scene-linear light that the film's view transform, look and exposure turn into `color` (`#rrggbb` as the picture
    shows it). Found by sending a pixel through them and correcting it until it comes out right. A color the view
    transform has no light for, such as a bright pure yellow under AgX, gets the one that looks nearest: its own hue,
    brighter or dimmer and a little paler, whichever comes out closest to the eye.
    """
    wanted = parse_color(color)[:3]
    aim = oklab(wanted)
    settings = scene.render.image_settings
    before = (settings.file_format, settings.color_mode, settings.color_depth)
    probe = bpy.data.images.new('MM · screen probe', 1, 1, alpha=False, float_buffer=True)
    path = Path(tempfile.gettempdir()) / ('mm-screen-probe-%d.png' % id(scene))

    def shown(light):
        probe.pixels = (*light, 1.0)
        probe.save_render(str(path), scene=scene)
        image = bpy.data.images.load(str(path))
        got = image.pixels[:3]
        bpy.data.images.remove(image)
        return got

    def miss(light):
        return sum((have - want) ** 2 for have, want in zip(oklab(shown(light)), aim))

    try:
        settings.file_format, settings.color_mode, settings.color_depth = 'PNG', 'RGB', '16'
        light = list(wanted)
        for _ in range(PROBES):
            got = shown(light)
            light = [min(BRIGHTEST, max(0.0, value * ((want + 1e-4) / (have + 1e-4)) ** 0.8)) for value, want, have in zip(light, wanted, got)]
        if miss(light) > CLOSE_ENOUGH:
            peak = max(wanted)
            gains = [0.25 * (BRIGHTEST / 0.25) ** (step / (PROBES - 1)) for step in range(PROBES)]
            # Its hue at every brightness, and paler toward white in a few steps
            lights = [[gain * (channel + (peak - channel) * pale / 8) for channel in wanted] for gain in gains for pale in range(5)]
            light = min(lights, key=miss)
    finally:
        settings.file_format, settings.color_mode, settings.color_depth = before
        bpy.data.images.remove(probe)
        path.unlink(missing_ok=True)
    return (*light, 1.0)


def text_material(scene, color):
    view = scene.view_settings
    name = 'MM · screen text %s %s %s %.3f' % (color, view.view_transform, view.look, view.exposure)
    existing = bpy.data.materials.get(name)
    return existing if existing is not None else material(name, picture_light(scene, color), 1.0)


def dark_material(kind, alpha):
    return material('MM · screen %s' % kind, (0.0, 0.0, 0.0, 1.0), alpha)


def write_parts(obj, plate):
    """
    What sits behind a Text's letters, as children sharing its letters: a shadow, and an outline for plain letters or a
    plate. Returns them, so their timing is written with the Text's.
    """
    wanted = {'shadow': True, 'outline': not plate, 'plate': plate}
    parts = {child.get('mm_part'): child for child in obj.children if child.get('mm_role') == PART_ROLE}
    scene = screen_scene(True)
    kept = []
    # Farthest first: Eevee draws see-through objects back to front
    for depth, kind in enumerate(('plate', 'shadow', 'outline')):
        part = parts.pop(kind, None)
        if not wanted[kind]:
            if part is not None:
                bpy.data.objects.remove(part)
            continue
        if part is None:
            part = bpy.data.objects.new('%s · %s' % (obj.name, kind), obj.data)
            part['mm_owner'] = OWNER
            part['mm_role'] = PART_ROLE
            part['mm_part'] = kind
            part['mm_id'] = '%s · %s' % (obj.get('mm_id'), kind)
            scene.collection.objects.link(part)
            part.parent = obj
            part.hide_select = True
        part.data = obj.data
        drop = PLATE_DROP if plate else DROP
        part.location = (0.0, -drop if kind == 'shadow' else 0.0, -0.1 * (3 - depth))
        for modifier in list(part.modifiers):
            part.modifiers.remove(modifier)
        if kind == 'shadow':
            # Its own material on the object, since the letters are the Text's
            slot = part.material_slots[0] if len(part.material_slots) else None
            if slot is not None:
                slot.link = 'OBJECT'
                slot.material = dark_material('shadow', SHADOW_ALPHA)
        else:
            modifier = part.modifiers.new('Screen', 'NODES')
            modifier.node_group = outline_group() if kind == 'outline' else plate_group()
        kept.append(part)
    for part in parts.values():
        bpy.data.objects.remove(part)
    return kept


def remove_parts(obj):
    for child in [child for child in obj.children if child.get('mm_role') == PART_ROLE]:
        bpy.data.objects.remove(child)


def geometry_group(name, build):
    group = bpy.data.node_groups.get(name)
    if group is not None:
        return group
    group = bpy.data.node_groups.new(name, 'GeometryNodeTree')
    group['mm_owner'] = OWNER
    group.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    group.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    source = group.nodes.new('NodeGroupInput')
    output = group.nodes.new('NodeGroupOutput')
    group.links.new(build(group, source.outputs[0]), output.inputs[0])
    return group


def outline_group():
    """The letters' outlines as a stroke `OUTLINE` wide on each side; the letters in front cover the inner half"""
    def build(group, geometry):
        stroke = group.nodes.new('GeometryNodeCurveToMesh')
        profile = group.nodes.new('GeometryNodeCurvePrimitiveCircle')
        profile.inputs['Radius'].default_value = OUTLINE
        profile.inputs['Resolution'].default_value = 8
        paint = group.nodes.new('GeometryNodeSetMaterial')
        paint.inputs['Material'].default_value = dark_material('outline', OUTLINE_ALPHA)
        # Only the half of the stroke that faces the camera draws, so it isn't see-through twice
        paint.inputs['Material'].default_value.use_backface_culling = True
        # A Text reaches its modifiers as filled letters: their outlines are the edges with a face on one side only
        faces = group.nodes.new('GeometryNodeInputMeshEdgeNeighbors')
        boundary = group.nodes.new('FunctionNodeCompare')
        boundary.data_type = 'INT'
        boundary.operation = 'EQUAL'
        boundary.inputs['B'].default_value = 1
        outlines = group.nodes.new('GeometryNodeMeshToCurve')
        group.links.new(faces.outputs['Face Count'], boundary.inputs['A'])
        group.links.new(geometry, outlines.inputs['Mesh'])
        group.links.new(boundary.outputs['Result'], outlines.inputs['Selection'])
        group.links.new(outlines.outputs['Curve'], stroke.inputs['Curve'])
        group.links.new(profile.outputs['Curve'], stroke.inputs['Profile Curve'])
        group.links.new(stroke.outputs['Mesh'], paint.inputs['Geometry'])
        return paint.outputs['Geometry']
    return geometry_group(OUTLINE_GROUP, build)


def plate_group():
    """A box around the letters, `PLATE_PADDING` wider on every side"""
    def build(group, geometry):
        bounds = group.nodes.new('GeometryNodeBoundBox')
        middle = group.nodes.new('ShaderNodeVectorMath')
        middle.operation = 'ADD'
        half = group.nodes.new('ShaderNodeVectorMath')
        half.operation = 'SCALE'
        half.inputs['Scale'].default_value = 0.5
        extent = group.nodes.new('ShaderNodeVectorMath')
        extent.operation = 'SUBTRACT'
        padded = group.nodes.new('ShaderNodeVectorMath')
        padded.operation = 'ADD'
        padded.inputs[1].default_value = (2 * PLATE_PADDING, 2 * PLATE_PADDING, 0.0)
        grid = group.nodes.new('GeometryNodeMeshGrid')
        grid.inputs['Vertices X'].default_value = 2
        grid.inputs['Vertices Y'].default_value = 2
        place = group.nodes.new('GeometryNodeTransform')
        paint = group.nodes.new('GeometryNodeSetMaterial')
        paint.inputs['Material'].default_value = dark_material('plate', PLATE_ALPHA)
        group.links.new(geometry, bounds.inputs['Geometry'])
        group.links.new(bounds.outputs['Min'], middle.inputs[0])
        group.links.new(bounds.outputs['Max'], middle.inputs[1])
        group.links.new(middle.outputs['Vector'], half.inputs[0])
        group.links.new(bounds.outputs['Max'], extent.inputs[0])
        group.links.new(bounds.outputs['Min'], extent.inputs[1])
        group.links.new(extent.outputs['Vector'], padded.inputs[0])
        group.links.new(grid.outputs['Mesh'], place.inputs['Geometry'])
        group.links.new(half.outputs['Vector'], place.inputs['Translation'])
        group.links.new(padded.outputs['Vector'], place.inputs['Scale'])
        group.links.new(place.outputs['Geometry'], paint.inputs['Geometry'])
        return paint.outputs['Geometry']
    return geometry_group(PLATE_GROUP, build)


def place(obj, width, height):
    """Where its style puts a Text in a frame of `width` by `height`, and its size there"""
    half = ORTHO_SCALE / 2 * min(1.0, height / max(width, 1))
    scale = half * 2 * float(obj.get(SIZE_PROPERTY, 0.06)) * FONT_SCALE * GLYPH_SCALE
    obj.location = (0.0, half * HEIGHTS.get(obj.get(STYLE_PROPERTY), 0.0), 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (scale, scale, scale)


def attach(scene, placed):
    """
    Lays the screen over the film: the screen scene takes the film's size, frames and speed, every Text in `placed` goes
    where its style puts it in its color, and the film's compositor gets the Alpha Over, or loses it when no Text is on the screen.
    Returns how many Texts the screen shows.
    """
    overlay = screen_scene()
    shown = texts()
    if overlay is not None:
        render = scene.render
        overlay.render.resolution_x, overlay.render.resolution_y = render.resolution_x, render.resolution_y
        overlay.render.resolution_percentage = 100
        overlay.render.fps, overlay.render.fps_base = render.fps, render.fps_base
        overlay.frame_start, overlay.frame_end = scene.frame_start, scene.frame_end
        for obj in placed:
            place(obj, render.resolution_x, render.resolution_y)
            paint = text_material(scene, obj.get(COLOR_PROPERTY) or '#ffffff')
            if len(obj.data.materials):
                obj.data.materials[0] = paint
            else:
                obj.data.materials.append(paint)
    composite(scene, overlay if shown else None)
    return len(shown)


def composite(scene, overlay):
    """The film's compositor with the screen over its picture, or without it. A compositor a person made stays theirs."""
    group = scene.compositing_node_group
    if group is not None and group.get('mm_owner') != OWNER:
        return
    if overlay is None:
        if group is None:
            return
        if group.name == GROUP:
            scene.compositing_node_group = None
            scene.render.use_compositing = False
        else:
            remove_over(group)
        return
    if group is None:
        group = bpy.data.node_groups.get(GROUP)
        if group is None:
            group = bpy.data.node_groups.new(GROUP, 'CompositorNodeTree')
            group['mm_owner'] = OWNER
            group.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
            layers = group.nodes.new('CompositorNodeRLayers')
            output = group.nodes.new('NodeGroupOutput')
            group.links.new(layers.outputs['Image'], output.inputs[0])
        scene.compositing_node_group = group
        scene.render.use_compositing = True
    over = group.nodes.get(OVER_NODE)
    if over is None:
        output = next(node for node in group.nodes if node.type == 'GROUP_OUTPUT')
        picture = output.inputs[0].links[0].from_socket
        layer = group.nodes.new('CompositorNodeRLayers')
        layer.name = LAYER_NODE
        over = group.nodes.new('CompositorNodeAlphaOver')
        over.name = OVER_NODE
        group.links.new(picture, over.inputs['Background'])
        group.links.new(layer.outputs['Image'], over.inputs['Foreground'])
        group.links.new(over.outputs['Image'], output.inputs[0])
    group.nodes[LAYER_NODE].scene = overlay


def remove_over(group):
    over = group.nodes.get(OVER_NODE)
    if over is None:
        return
    output = next(node for node in group.nodes if node.type == 'GROUP_OUTPUT')
    links = over.inputs['Background'].links
    if links:
        group.links.new(links[0].from_socket, output.inputs[0])
    group.nodes.remove(over)
    layer = group.nodes.get(LAYER_NODE)
    if layer is not None:
        group.nodes.remove(layer)
