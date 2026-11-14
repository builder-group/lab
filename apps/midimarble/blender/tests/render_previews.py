"""Renders the Library's preview of every built-in skin and Decor item, 320 px square, as one set: one light rig, one
orthographic camera from a little above and to the left fitted to the body with the same margin, and one backdrop,
with no theme. Skins wear their own colors where they have them; Particles, Burst and Color Wash show on a patch of
the backdrop. Pillow, through `python3`, quantizes each PNG.

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/render_previews.py --
     [--out public] [--only platform:gold,decor:star,text] [--size 320] [--samples 64]

Writes `<out>/skins/<element>-<name>.png`, such as `platform-device-dark.png`, `<out>/decor/<preview>`, and `<out>/decor/text.png` for Insert's Text
tile.
"""
import argparse
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker import decor, skin_catalog, skins, themes, walltext  # noqa: E402
from mm_worker.util import parse_color  # noqa: E402

APP_DIR = Path(__file__).resolve().parents[2]
BACKDROP = (0xD6, 0xD4, 0xD0)
# Share of the tile the body's bounds take
FILL = 0.74
# Camera: tilted down and turned from the left, so a body shows its top, its front and its depth off the wall
CAMERA_ROTATION = (math.radians(76.0), 0.0, math.radians(-18.0))
# The kit's marble (`KIT_SCALE` in pieces.ts), the first marble color, and Pegboard's toy color for it
MARBLE_RADIUS = 0.012
MARBLE_COLOR = '#3478f6'
TOY_COLOR = '#8ac6d6'
# How far out a film's marbles roll with default platforms, so posts stand as long as in a film
PATH_DEPTH = 0.065
# Light rig, travel directions in wall terms (right, into the wall, down): a soft key from the upper left that casts
# the only shadow, a dim fill from the right and a rim from above and behind that edges metal
KEY = {'energy': 2.2, 'angle': 14.0, 'direction': (0.45, 0.62, -0.64), 'shadow': True}
FILL_LIGHT = {'energy': 0.5, 'angle': 30.0, 'direction': (-0.7, 0.7, -0.15), 'shadow': False}
RIM = {'energy': 2.0, 'angle': 10.0, 'direction': (-0.25, -0.55, -0.8), 'shadow': False}
WORLD = {'color': (0.62, 0.61, 0.6), 'strength': 0.45, 'studio': True}
EFFECT_THEME = 'pegboard'
# A Color Wash's pool on the backdrop: full color inside the first radius (m), the backdrop past the second, and how much
# of the wash color the middle takes
WASH_POOL = (0.035, 0.095)
WASH_STRENGTH = 1.0
# Insert's Text tile: two letters as a Text stands on the wall, in warm white
TEXT = {'text': 'Aa', 'size': 0.03, 'color': '#fbf5ea'}
FPS = 30.0

parser = argparse.ArgumentParser()
parser.add_argument('--out', default=str(APP_DIR / 'public'))
parser.add_argument('--only', default='')
parser.add_argument('--size', type=int, default=320)
parser.add_argument('--samples', type=int, default=64)
arguments = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
only = {value for value in arguments.only.split(',') if value}
out = Path(arguments.out).resolve()
work = Path(tempfile.mkdtemp(prefix='mm-previews-'))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = scene.render.resolution_y = arguments.size
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
# No render dither: a flat backdrop stays one color, so the PNG stays small
scene.render.dither_intensity = 0.0
scene.render.fps = int(FPS)
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = 0.5
eevee = scene.eevee
eevee.taa_render_samples = arguments.samples
eevee.use_shadows = True
eevee.shadow_ray_count = 2
eevee.shadow_step_count = 8
eevee.use_raytracing = True
eevee.ray_tracing_method = 'SCREEN'
eevee.use_fast_gi = True
eevee.fast_gi_method = 'GLOBAL_ILLUMINATION'

rig = bpy.data.collections.new('MM preview rig')
scene.collection.children.link(rig)
subject = bpy.data.collections.new('MM preview subject')
scene.collection.children.link(subject)

world = bpy.data.worlds.new('MM preview world')
world.use_nodes = True
themes.studio_environment(world, WORLD)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = WORLD['strength']
scene.world = world

backdrop_mesh = bpy.data.meshes.new('MM preview backdrop')
backdrop_mesh.from_pydata([(-2, 0, -2), (2, 0, -2), (2, 0, 2), (-2, 0, 2)], [], [(0, 1, 2, 3)])
backdrop = bpy.data.objects.new('MM preview backdrop', backdrop_mesh)
backdrop.location.y = 0.0002
backdrop.visible_shadow = False
backdrop_material = bpy.data.materials.new('MM preview backdrop')
backdrop_material.use_nodes = True
backdrop_shader = backdrop_material.node_tree.nodes['Principled BSDF']
backdrop_shader.inputs['Roughness'].default_value = 0.95
backdrop_mesh.materials.append(backdrop_material)
rig.objects.link(backdrop)


def add_sun(name, settings):
    data = bpy.data.lights.new(name, 'SUN')
    data.energy = settings['energy']
    data.angle = math.radians(settings['angle'])
    data.use_shadow = settings['shadow']
    data.use_shadow_jitter = True
    data.shadow_jitter_overblur = 10.0
    data.shadow_maximum_resolution = 0.0002
    sun = bpy.data.objects.new(name, data)
    sun.rotation_euler = themes.sun_rotation(settings['direction'])
    rig.objects.link(sun)
    return sun


for name, settings in (('key', KEY), ('fill', FILL_LIGHT), ('rim', RIM)):
    add_sun('MM preview ' + name, settings)


camera_data = bpy.data.cameras.new('MM preview camera')
camera_data.type = 'ORTHO'
camera_data.clip_start = 0.001
camera_data.clip_end = 10.0
camera = bpy.data.objects.new('MM preview camera', camera_data)
camera.rotation_euler = CAMERA_ROTATION
rig.objects.link(camera)
scene.camera = camera


def frame(points):
    """Centers the camera on the points' bounds as it sees them and fits them into `FILL` of the tile"""
    camera.location = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    to_camera = camera.matrix_world.inverted()
    seen = [to_camera @ point for point in points]
    low = Vector((min(p.x for p in seen), min(p.y for p in seen), min(p.z for p in seen)))
    high = Vector((max(p.x for p in seen), max(p.y for p in seen), max(p.z for p in seen)))
    center = Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, high.z + 1.0))
    camera.location = camera.matrix_world @ center
    camera_data.ortho_scale = max(high.x - low.x, high.y - low.y) / FILL
    bpy.context.view_layer.update()


def mesh_points(objects):
    points = []
    for obj in objects:
        if obj.type not in {'MESH', 'FONT'} or obj.hide_render:
            continue
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        points += [obj.matrix_world @ vertex.co for vertex in mesh.vertices]
        evaluated.to_mesh_clear()
    return points


def clear_subject():
    for obj in list(subject.all_objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in [mesh for mesh in bpy.data.meshes if mesh.users == 0]:
        bpy.data.meshes.remove(mesh)


def render(path):
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    return path


# Backdrop


def to_linear(value):
    value /= 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def calibrate_backdrop():
    """Sets the backdrop's albedo so an empty tile renders as `BACKDROP`, whatever the rig and view transform"""
    target = [to_linear(channel) for channel in BACKDROP]
    albedo = [0.6, 0.6, 0.6]
    size = (scene.render.resolution_x, scene.render.resolution_y)
    scene.render.resolution_x = scene.render.resolution_y = 16
    camera.location = (0.0, -1.0, 0.0)
    camera_data.ortho_scale = 0.1
    for _ in range(10):
        backdrop_shader.inputs['Base Color'].default_value = (*albedo, 1.0)
        path = render(work / 'backdrop.png')
        image = bpy.data.images.load(str(path))
        pixels = list(image.pixels)
        bpy.data.images.remove(image)
        middle = (8 * 16 + 8) * 4
        seen = [to_linear(round(pixels[middle + channel] * 255)) for channel in range(3)]
        albedo = [min(1.0, value * want / max(got, 1e-4)) for value, want, got in zip(albedo, target, seen)]
    scene.render.resolution_x, scene.render.resolution_y = size
    print('BACKDROP albedo %.3f %.3f %.3f renders %s' % (*albedo, [round(value * 255) for value in pixels[middle:middle + 3]]))


# Skins

# A rail is short, so its wires keep some thickness at tile size; a tunnel is thick enough to run longer
RAIL = [(-0.024 + 0.048 * t, 0.016 - 0.032 * t - 0.008 * math.sin(math.pi * t)) for t in (i / 15 for i in range(16))]
TUNNEL = [(-0.035 + 0.07 * t, 0.022 - 0.044 * t - 0.008 * math.sin(math.pi * t)) for t in (i / 15 for i in range(16))]
BOWL = [(0.045 * math.cos(math.radians(a)), 0.045 * math.sin(math.radians(a))) for a in range(150, -91 - 1, -10)] + \
       [(0.045 * math.cos(math.radians(a)), 0.045 * math.sin(math.radians(a))) for a in range(-100, -211, -10)]
BODIES = {
    'platform': {'params': {'length': 0.05, 'thickness': 0.012, 'depth': 0.13}},
    'rail': {'params': {'radius': 0.00375, 'gap': 0.015}, 'paths': [RAIL]},
    'tunnel': {'params': {'radius': 0.003, 'bore': 0.006}, 'path': TUNNEL},
    'windmill': {'params': {'bladeCount': 4, 'bladeLength': 0.09, 'bladeThickness': 0.009, 'hubRadius': 0.012, 'depth': 0.045},
                 'angle': math.radians(45)},
    'bowl': {'params': {'size': 0.045, 'radius': 0.00375}, 'paths': [BOWL]},
}


CATALOG_SKINS = {skin['id']: skin for entry in skin_catalog.ELEMENTS.values() for skin in entry['skins']}


def worn(skin_id):
    """A skin in its own colors wherever it has them (Color: Skin), so a tile looks like its name; the marble's color
    otherwise"""
    return {'assetId': skin_id, **({'colorSource': 'skin'} if 'skin' in CATALOG_SKINS[skin_id]['colorSources'] else {})}


def points_of(path):
    return [{'x': x, 'y': y} for x, y in path]


def build(holder, spec, name):
    root = bpy.data.objects.new(name, spec['root'])
    subject.objects.link(root)
    root.parent = holder
    for part in spec['parts']:
        obj = bpy.data.objects.new(name + ' ' + part['role'], part['mesh'])
        subject.objects.link(obj)
        obj.parent = root
    return root


def holder_at(location, angle=0.0):
    holder = bpy.data.objects.new('MM preview holder', None)
    subject.objects.link(holder)
    holder.location = location
    holder.rotation_euler = (0.0, -angle, 0.0)
    return holder


def add_piece(skin_id):
    element = skin_id.split(':', 1)[0]
    body = BODIES[element]
    piece = {'id': 'preview', 'name': skin_id, 'type': element, 'color': MARBLE_COLOR, 'toyColor': TOY_COLOR,
             'position': {'x': 0.0, 'y': 0.0}, 'angle': body.get('angle', 0.0), 'params': body['params'],
             'path': points_of(body.get('path', [])), 'paths': [points_of(path) for path in body.get('paths', [])],
             'skin': worn(skin_id)}
    context = {**skins.skin_context('studio', MARBLE_RADIUS), 'pathDepth': PATH_DEPTH}
    depth = body['params'].get('depth', skins.DEFAULT_PIECE_DEPTH)
    holder = holder_at((0.0, -depth / 2, 0.0), piece['angle'])
    build(holder, skins.build_spec('piece', piece, context), skin_id)


def add_marble(skin_id, x=0.0, z=0.0):
    marble = {'radius': MARBLE_RADIUS, 'color': MARBLE_COLOR, 'skin': worn(skin_id)}
    context = skins.skin_context('studio', MARBLE_RADIUS)
    holder = holder_at((x, -(MARBLE_RADIUS + 0.0015), z))
    # Turned a little so a swirl or a cat's eye faces the camera at an angle
    holder.rotation_euler = (math.radians(20), math.radians(-30), math.radians(25))
    build(holder, skins.build_spec('marble', marble, context), skin_id)


def render_skin(skin_id):
    element = skin_id.split(':', 1)[0]
    clear_subject()
    if skin_id == 'marble:contrast':
        # Pearl or Deep: the theme picks one, so the tile shows both
        add_marble('marble:pearl', -MARBLE_RADIUS * 1.05, MARBLE_RADIUS * 0.35)
        add_marble('marble:deep', MARBLE_RADIUS * 1.05, -MARBLE_RADIUS * 0.35)
    elif element == 'marble':
        add_marble(skin_id)
    else:
        add_piece(skin_id)
    bpy.context.view_layer.update()
    frame(mesh_points(subject.all_objects))
    path = out / 'skins' / (skin_id.replace(':', '-') + '.png')
    render(path)
    print('PREVIEW', path.name)
    return path


# Decor


def wash_pool(item):
    """A Color Wash: a saturated pool of its color over most of the backdrop, fading to the backdrop before the corners.
    Added light only pales a lit wall in the AgX view, so the pool is a gel on the backdrop: under the same rig, its
    albedo turns to the wash color toward the middle. Returns the backdrop's own material, to put back."""
    material = bpy.data.materials.get('MM preview backdrop wash') or backdrop_material.copy()
    material.name = 'MM preview backdrop wash'
    tree = material.node_tree
    nodes, links = tree.nodes, tree.links
    shader = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
    coordinates = nodes.new('ShaderNodeTexCoord')
    distance = nodes.new('ShaderNodeVectorMath')
    distance.operation = 'LENGTH'
    links.new(coordinates.outputs['Object'], distance.inputs[0])
    falloff = nodes.new('ShaderNodeMapRange')
    falloff.interpolation_type = 'SMOOTHSTEP'
    falloff.inputs['From Min'].default_value = WASH_POOL[0]
    falloff.inputs['From Max'].default_value = WASH_POOL[1]
    falloff.inputs['To Min'].default_value = WASH_STRENGTH
    falloff.inputs['To Max'].default_value = 0.0
    links.new(distance.outputs['Value'], falloff.inputs['Value'])
    mix = nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.inputs['A'].default_value = backdrop_shader.inputs['Base Color'].default_value
    mix.inputs['B'].default_value = parse_color(item['color'])
    links.new(falloff.outputs['Result'], mix.inputs['Factor'])
    links.new(mix.outputs['Result'], shader.inputs['Base Color'])
    backdrop.data.materials[0] = material
    return backdrop_material


def render_decor(item_id, item):
    clear_subject()
    entry = {'id': 'decor:' + item_id, 'name': item['label'], 'item': item_id, 'position': {'x': 0.0, 'y': 0.0}, 'scale': 1.0, 'rotation': 0.0}
    if item.get('effect') == 'wash':
        frame([Vector((x, 0.0, z)) for x in (-item['halfWidth'], item['halfWidth']) for z in (-item['halfHeight'], item['halfHeight'])])
        own = wash_pool(item)
        path = render_tile(out / 'decor' / item['preview'])
        backdrop.data.materials[0] = own
        return path
    obj, problem = decor.create_decor(str(work), entry, subject, {})
    if obj is None:
        raise RuntimeError(problem)
    obj[decor.SOURCE_PROPERTY] = item_id
    decor.write_decor(obj, entry, FPS, 1.0)
    scene.frame_set(1)
    if 'effect' in item:
        # An effect fills its frame; a tile is a small patch of wall, so it shows the effect close up
        half_width, half_height = item['halfWidth'], item['halfHeight']
        frame([Vector((x, 0.0, z)) for x in (-half_width, half_width) for z in (-half_height, half_height)])
        entry['snowfall'] = {'density': 0.25, 'size': 5.0, 'speed': 1.0, 'color': item['color']}
        # A Burst a moment after a hit in the middle, its sparks spread out and large enough to read
        entry['burst'] = {'count': 24, 'size': 1.5, 'decay': 0.4, 'events': [{'time': 0.0, 'x': 0.0, 'y': -half_height * 0.2, 'marble': -1, 'color': item['color']}]}
        scene.frame_set(3 if item['effect'] == 'burst' else 1)
        decor.attach_effects([entry], subject, camera, scene, FPS, 1.0, EFFECT_THEME)
    else:
        bpy.context.view_layer.update()
        frame(mesh_points([obj, *decor.parts_of(obj)]))
    return render_tile(out / 'decor' / item['preview'])


def render_text():
    """Insert's Text tile: a Text on the wall as the worker builds one, in its bold rounded font"""
    clear_subject()
    data = bpy.data.curves.new('MM preview text', 'FONT')
    obj = bpy.data.objects.new('MM preview text', data)
    subject.objects.link(obj)
    entry = {'id': 'text', **TEXT}
    walltext.write_text(str(work), obj, entry)
    walltext.write_timing(obj, entry, FPS, 1.0)
    bpy.context.view_layer.update()
    frame(mesh_points([obj]))
    return render_tile(out / 'decor' / 'text.png')


def render_tile(path):
    render(path)
    scene.frame_set(1)
    print('PREVIEW', path.name)
    return path


# Quantizing


QUANTIZE = """
import sys
from PIL import Image
backdrop = tuple(int(sys.argv[1][index:index + 2], 16) for index in (0, 2, 4))
for path in sys.argv[2:]:
    image = Image.open(path).convert('RGB').quantize(192)
    palette = image.getpalette()
    # Entries within a level or two of the backdrop take its exact color, so every tile's backdrop matches
    for index in range(len(palette) // 3):
        if max(abs(palette[index * 3 + channel] - backdrop[channel]) for channel in range(3)) <= 2:
            palette[index * 3:index * 3 + 3] = backdrop
    image.putpalette(palette)
    image.save(path, optimize=True)
"""


def quantize(paths):
    """192 colors keep a tile small; Blender's Python has no Pillow, so `python3` runs it"""
    python = shutil.which('python3')
    backdrop = '%02x%02x%02x' % BACKDROP
    if python is None or subprocess.run([python, '-c', QUANTIZE, backdrop, *map(str, paths)]).returncode != 0:
        print('WARNING: the previews are not quantized: python3 with Pillow is missing')


calibrate_backdrop()
written = []
(out / 'skins').mkdir(parents=True, exist_ok=True)
(out / 'decor').mkdir(parents=True, exist_ok=True)
for element, entry in skin_catalog.ELEMENTS.items():
    for skin in entry['skins']:
        # The skins the Library lists, by their preview; None borrows another's, and old ids kept for older projects have none
        if skin['id'].endswith(':none') or skin.get('preview') is None or (only and skin['id'] not in only):
            continue
        written.append(render_skin(skin['id']))
for item_id, item in decor.ITEMS.items():
    if only and 'decor:' + item_id not in only:
        continue
    written.append(render_decor(item_id, item))
if not only or 'text' in only:
    written.append(render_text())
quantize(written)
shutil.rmtree(work, ignore_errors=True)
print('PREVIEWS', len(written))
