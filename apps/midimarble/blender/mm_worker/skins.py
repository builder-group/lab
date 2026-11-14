"""Built-in skins per element, with hit reactions. A skin carries no theme: `skin_catalog.resolve_look` says which skin
and properties a piece wears, its own or its theme's, and the builders here draw it the same in every theme.

A default skin is a mesh object parented to its holder, tagged `mm_skin = 'default'`. Moving parts, such as a
platform's bar, are child objects tagged `mm_part`; reactions drive them from the holder's `Hit · since` so the holder
and its keyframes are never changed. The skin root keeps any local offset the user gives it.

Ownership: the app rebuilds a default skin only while it is unedited. `mm_skin_print` fingerprints the skin as
the app built it (meshes, materials, modifiers and parts). A skin whose fingerprint changed, or whose `mm_skin`
is not `default`, belongs to the user and is never touched.

Local frame of a piece holder: x along the piece, z up in the piece's frame, y into the wall. The holder sits at
y = -(wallOffset + depth / 2), so the wall plane is at local y = wallOffset + depth / 2.
"""
import hashlib
import json
import math

import bpy
from mathutils import Vector

from . import skin_catalog, skin_materials, themes
from .geometry import MeshBuilder, rounded_polyline
from .util import DEFAULT_MARBLE_RADIUS, DEFAULT_PIECE_DEPTH, MARBLE_WALL_GAP, OWNER, parse_color

DEFAULT_SKIN = 'default'
REACTION_PATHS = (('location', 2), ('rotation_euler', 1), ('["mm_flash"]', -1))
# Asset reaction parts move through their delta transforms, so their modeled transform stays intact
ASSET_REACTION_PATHS = (
    ('delta_location', 0), ('delta_location', 1), ('delta_location', 2),
    ('delta_rotation_euler', 0), ('delta_rotation_euler', 1), ('delta_rotation_euler', 2), ('["mm_flash"]', -1),
)
VISIBILITY_PATHS = ('hide_render', 'hide_viewport')
# Design reaction presets; anything else keeps the theme's reaction
REACTION_PRESETS = ('none', 'press', 'wobble', 'glow', 'lightUp')
DEFAULT_PRESS = 0.0015
DEFAULT_WOBBLE_DEGREES = 8.0
DEFAULT_WOBBLE_HZ = 10.0
DEFAULT_GLOW = 6.0
# A default windmill skin glows briefly when a marble strikes a blade, unless Design picks another reaction
WINDMILL_FLASH = 1.2
# Reactions read the holder's Trigger `Hit · since` (seconds since its last hit, `triggers.py`) as `s` and decay as
# exp(-s / HIT_TAU), the shape of its `Hit · pulse`; before the first hit `s` is far past any decay
HIT_DECAY = 0.25
HIT_TAU = HIT_DECAY / 5
REACTION_SOURCE = 'Hit · since'
HIT_COUNT = 'Hit · count'
HIT_UNTIL = 'Hit · until'
# Light Up: the object's `mm_lit` runs 0 to its Glow and stays, read by its materials (`skin_materials.lit_ready`) with
# `mm_lit_color` and `mm_lit_tint`, which say what it lights in, and `mm_lit_gain`, the theme's `shine`. A Flash is the
# same light gone after its Decay: FLASH_GLOW at Strength 1, brighter than a Light Up's usual Glow, as it is short
LIT_PATH = '["mm_lit"]'
FLASH_GLOW = 1.5
# Squash: a marble flattens on the wall's vertical at a hit and springs back through a stretch, about its lowest point
SQUASH_MODIFIER = 'MM squash'
SQUASH_GROUP = 'MM · squash'
# The share of a squash a marble stretches by as it falls into a hit, and the seconds that takes
SQUASH_LEAD = 0.35
SQUASH_LEAD_TAU = 0.035


def skin_context(theme, marble_radius=DEFAULT_MARBLE_RADIUS, reactions=None, parts=None, triggers=None):
    settings = themes.theme_settings(theme)
    merged = dict(settings['reactions'])
    for name, value in (reactions or {}).items():
        if name in merged and isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
            merged[name] = float(value)
    # A Light Up's and a Flash's light keeps its look as the film's Exposure moves
    merged['shine'] = merged.get('shine', 1.0) * 2 ** -settings.get('exposure', 0.0)
    parts = skin_catalog.clean_parts(parts)
    context = {'theme': themes.theme_name(theme), 'marbleRadius': float(marble_radius), 'reactions': merged, 'parts': parts}
    # Each Marker's `since` on the Scene, which puts out a Light Up that lasts until the next Marker
    context['markers'] = sorted(channel['name'] for channel in (triggers or {}).get('scene') or []
                                if channel['name'].startswith('Marker · ') and channel['name'].endswith(' · since'))
    # A project theme's Glow: one color for every glowing edge instead of each marble's
    if settings.get('glow') is not None:
        context['glow'] = tuple(settings['glow'])
    return context


# Public entry points


def create_marble_skin(holder, marble, collection, context):
    return _create(holder, 'marble', marble, collection, context)


def create_piece_skin(holder, piece, collection, context):
    return _create(holder, 'piece', piece, collection, context)


def refresh_default_skin(skin, kind, entity, context, collection=None):
    """Rebuilds an unedited default skin whose theme or parameters changed. Returns what happened."""
    if skin.get('mm_skin') != DEFAULT_SKIN or skin.type != 'MESH':
        return 'custom'
    stored = skin.get('mm_skin_print')
    if stored is not None and stored != fingerprint(skin):
        return 'edited'
    holder = skin.parent
    if kind == 'marble' and holder is not None and not skin.get('mm_visibility'):
        add_visibility(skin, holder)
    key = skin_key(kind, entity, context)
    if skin.get('mm_skin_key') == key:
        return 'kept'
    spec = shared_spec(kind, entity, context, key)
    previous = skin.data
    skin.data = spec['root']
    if previous.users == 0:
        bpy.data.meshes.remove(previous)
    for modifier in list(skin.modifiers):
        # Skins from earlier versions carried a bevel modifier; bevels are now part of the mesh
        if modifier.name == 'Bevel' and modifier.type == 'BEVEL':
            skin.modifiers.remove(modifier)
    for part in [child for child in skin.children if child.get('mm_part')]:
        remove_object(part)
    release_root_flash(skin)
    add_root_flash(skin, holder, spec.get('flash', 0.0), spec.get('tau', HIT_TAU))
    release_lit(skin)
    if spec.get('lit') and spec['lit']['root']:
        add_lit(skin, holder, spec['lit'])
    if kind == 'marble':
        sync_squash(skin, holder, entity, context)
    collection = collection or (skin.users_collection[0] if skin.users_collection else None)
    for part_spec in spec['parts']:
        _add_part(skin, holder, part_spec, collection, entity, context)
    skin['mm_skin_key'] = key
    skin['mm_skin_print'] = fingerprint(skin)
    return 'rebuilt'


def add_visibility(skin, holder):
    """Hides a marble skin while its holder's `mm_visible` is 0, such as inside a tunnel"""
    if 'mm_visible' not in holder:
        holder['mm_visible'] = 1.0
    for path in VISIBILITY_PATHS:
        driver = skin.driver_add(path).driver
        driver.type = 'SCRIPTED'
        variable = driver.variables[0] if len(driver.variables) else driver.variables.new()
        variable.name = 'v'
        variable.type = 'SINGLE_PROP'
        variable.targets[0].id_type = 'OBJECT'
        variable.targets[0].id = holder
        variable.targets[0].data_path = '["mm_visible"]'
        driver.expression = 'v < 0.5'
    skin['mm_visibility'] = True


def release_reactions(obj):
    """Removes the app's reaction and visibility drivers, used when a skin leaves its holder"""
    if obj.animation_data is None:
        return
    if obj.get('mm_visibility'):
        for path in VISIBILITY_PATHS:
            obj.driver_remove(path)
    release_root_flash(obj)
    release_lit(obj)
    release_squash(obj)
    paths = REACTION_PATHS if obj.get('mm_part') else ASSET_REACTION_PATHS if obj.get('mm_react') else ()
    for path, index in paths:
        try:
            if index >= 0:
                obj.driver_remove(path, index)
            else:
                obj.driver_remove(path)
        except TypeError:
            pass


def add_root_flash(skin, holder, strength, tau=HIT_TAU):
    """Emission flash of a whole skin on each hit, for skins without moving parts such as a windmill"""
    if holder is None or not strength:
        return
    skin['mm_flash'] = 0.0
    drive(skin, '["mm_flash"]', -1, holder, decay('%.4f' % strength, tau))
    skin['mm_root_flash'] = True


def release_root_flash(obj):
    if obj.get('mm_root_flash') and obj.animation_data is not None:
        obj.driver_remove('["mm_flash"]')
        obj['mm_flash'] = 0.0
    if 'mm_root_flash' in obj:
        del obj['mm_root_flash']


# A Marker set on a note and the note's hit land on the same frame or one apart (hits on the 1/30 contact grid, Markers on
# the film's frame), so a hit up to one contact step before a Marker counts as struck at it
MARKER_TOLERANCE = 0.05


def lit_expression(lit):
    """A Light Up's `mm_lit`: 0 until the first hit (`c` counts them), up to its Glow over Fade In seconds of `s`, and
    there it stays; with Until: Next Marker, only while the hit is newer than the last Marker (`m0`, `m1`…), or as new: a
    hit on the Marker's frame reads the same seconds as the Marker. A Flash, with a `tau`, is its strength at each hit and
    gone as `decay` goes."""
    if lit.get('tau'):
        return decay('%.4f' % lit['strength'], lit['tau'])
    fade = lit['fadeIn']
    rise = 'min(s/%.4f, 1)' % fade if fade > 1e-4 else '1'
    if lit['markers']:
        newest = 'min(%s)' % ', '.join('m%d' % index for index in range(len(lit['markers']))) if len(lit['markers']) > 1 else 'm0'
        return '%.4f*(c > 0.5)*(s < %s + %.2f)*%s' % (lit['strength'], newest, MARKER_TOLERANCE, rise)
    return '%.4f*(c > 0.5)*(%s if c < 1.5 else 1)' % (lit['strength'], rise)


def add_lit(obj, holder, lit):
    """Light Up on one object of a skin: per object, so bodies sharing a mesh and its materials light on their own"""
    if holder is None:
        return
    color = lit['color']
    obj['mm_lit'] = 0.0
    obj['mm_lit_color'] = [float(value) for value in (color or (1.0, 1.0, 1.0))[:3]]
    obj['mm_lit_tint'] = 1.0 if color else 0.0
    obj['mm_lit_gain'] = float(lit['gain'])
    scene = bpy.context.scene
    variables = [('s', holder, REACTION_SOURCE)]
    if not lit.get('tau'):
        variables += [('c', holder, HIT_COUNT), *(('m%d' % index, scene, name) for index, name in enumerate(lit['markers']))]
    drive_expression(obj, LIT_PATH, -1, lit_expression(lit), variables)
    obj['mm_lit_driver'] = True


def release_lit(obj):
    if obj.get('mm_lit_driver') and obj.animation_data is not None:
        obj.driver_remove(LIT_PATH)
        obj['mm_lit'] = 0.0
    if 'mm_lit_driver' in obj:
        del obj['mm_lit_driver']


def squash_of(marble, context):
    """A marble's Squash, `(strength, decay)`, or None without one"""
    look = marble_look(marble, context)
    if look['onHit'] != 'squash':
        return None
    strength = min(0.6, skin_catalog.hit_setting(look, 'squash', 'strength'))
    return (strength, skin_catalog.hit_setting(look, 'squash', 'decay')) if strength > 0 else None


def squash_expression(strength, decay_seconds):
    """How flat a marble is, as a share of its height: `strength` at the hit, springing back through one stretch within
    `decay_seconds` of `s`, and stretched a little over the last moments of `u`, the seconds to its next hit, which is 0
    on the hit's own frame"""
    tau = decay_seconds / 3
    return '%.4f*exp(-s/%.4f)*cos(%.4f*s) - %.4f*exp(-u/%.4f)*(u > 0.0001)' % (strength, tau, 2 * math.pi / (0.85 * decay_seconds), strength * SQUASH_LEAD, SQUASH_LEAD_TAU)


def sync_squash(skin, holder, marble, context):
    """Gives a marble's skin its Squash, or takes it away: a Geometry Nodes modifier, since the holder rolls and the
    flattening has to stay upright; its Amount is driven from the holder's `Hit · since` and `Hit · until`"""
    release_squash(skin)
    squash = squash_of(marble, context)
    if squash is None or holder is None or skin.type != 'MESH':
        return
    modifier = skin.modifiers.new(SQUASH_MODIFIER, 'NODES')
    modifier.node_group = squash_group()
    inputs = {item.name: item.identifier for item in modifier.node_group.interface.items_tree if item.in_out == 'INPUT'}
    set_modifier_input(modifier, inputs['Radius'], float(marble['radius']))
    fcurve = add_modifier_input_driver(skin, modifier, inputs['Amount'])
    write_driver(fcurve.driver, squash_expression(*squash), [('s', holder, REACTION_SOURCE), ('u', holder, HIT_UNTIL)])


def release_squash(obj):
    modifier = obj.modifiers.get(SQUASH_MODIFIER) if obj.type == 'MESH' else None
    if modifier is None:
        return
    for fcurve in list(obj.animation_data.drivers if obj.animation_data else []):
        if fcurve.data_path.startswith('modifiers["%s"]' % SQUASH_MODIFIER):
            obj.animation_data.drivers.remove(fcurve)
    obj.modifiers.remove(modifier)


def modifier_input_path(modifier, identifier, legacy=False):
    """The path of a Geometry Nodes modifier's input: an RNA property since Blender 5.2, a custom property before"""
    return ('modifiers["%s"]["%s"]' if legacy else 'modifiers["%s"].properties.inputs.%s.value') % (modifier.name, identifier)


def add_modifier_input_driver(obj, modifier, identifier):
    try:
        return obj.driver_add(modifier_input_path(modifier, identifier))
    except TypeError:
        return obj.driver_add(modifier_input_path(modifier, identifier, legacy=True))


def set_modifier_input(modifier, identifier, value):
    properties = getattr(modifier, 'properties', None)
    if properties is not None and hasattr(properties, 'inputs'):
        getattr(properties.inputs, identifier).value = value
    else:
        modifier[identifier] = value


def squash_group():
    """Flattens a mesh by Amount along the world's up, widening it to keep its volume, about its lowest point, Radius
    below its origin; a negative Amount stretches it. One group for every marble."""
    group = bpy.data.node_groups.get(SQUASH_GROUP)
    if group is not None:
        return group
    group = bpy.data.node_groups.new(SQUASH_GROUP, 'GeometryNodeTree')
    group[OWNER] = True
    group.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    group.interface.new_socket('Amount', in_out='INPUT', socket_type='NodeSocketFloat')
    group.interface.new_socket('Radius', in_out='INPUT', socket_type='NodeSocketFloat')
    group.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    nodes, links = group.nodes, group.links
    source, sink = nodes.new('NodeGroupInput'), nodes.new('NodeGroupOutput')

    def math_node(operation, a, b=None):
        node = nodes.new('ShaderNodeMath')
        node.operation = operation
        for index, value in enumerate((a, b)):
            if value is None:
                continue
            if isinstance(value, (int, float)):
                node.inputs[index].default_value = value
            else:
                links.new(value, node.inputs[index])
        return node.outputs[0]

    def rotated(vector, rotation):
        node = nodes.new('FunctionNodeRotateVector')
        links.new(vector, node.inputs['Vector'])
        links.new(rotation, node.inputs['Rotation'])
        return node.outputs['Vector']

    # The skin turns with its rolling holder: its world rotation takes a point to the upright frame and back
    info = nodes.new('GeometryNodeObjectInfo')
    info.transform_space = 'ORIGINAL'
    links.new(nodes.new('GeometryNodeSelfObject').outputs[0], info.inputs['Object'])
    back = nodes.new('FunctionNodeInvertRotation')
    links.new(info.outputs['Rotation'], back.inputs['Rotation'])
    amount, radius = source.outputs['Amount'], source.outputs['Radius']
    upright = rotated(nodes.new('GeometryNodeInputPosition').outputs[0], info.outputs['Rotation'])
    wide = math_node('ADD', 1.0, math_node('MULTIPLY', amount, 0.5))
    factors = nodes.new('ShaderNodeCombineXYZ')
    links.new(wide, factors.inputs['X'])
    links.new(wide, factors.inputs['Y'])
    links.new(math_node('SUBTRACT', 1.0, amount), factors.inputs['Z'])
    scaled = nodes.new('ShaderNodeVectorMath')
    scaled.operation = 'MULTIPLY'
    links.new(upright, scaled.inputs[0])
    links.new(factors.outputs[0], scaled.inputs[1])
    drop = nodes.new('ShaderNodeCombineXYZ')
    links.new(math_node('MULTIPLY', math_node('MULTIPLY', amount, radius), -1.0), drop.inputs['Z'])
    moved = nodes.new('ShaderNodeVectorMath')
    moved.operation = 'ADD'
    links.new(scaled.outputs[0], moved.inputs[0])
    links.new(drop.outputs[0], moved.inputs[1])
    placed = nodes.new('GeometryNodeSetPosition')
    links.new(source.outputs['Geometry'], placed.inputs['Geometry'])
    links.new(rotated(moved.outputs[0], back.outputs['Rotation']), placed.inputs['Position'])
    links.new(placed.outputs['Geometry'], sink.inputs[0])
    return group


def piece_reaction(piece, context):
    """Reaction amounts of a piece: the theme's, or the preset its skin's On Hit names.

    `press` (meters along the contact normal) and `dip` (degrees of tilt) for presses, `wobble` (degrees) and
    `frequency` (Hz) for a decaying wobble, `flash` for the emission strength of a glow and `tau` for how fast it goes,
    `lit` for a Light Up: its Glow, Fade In seconds and the Markers that put it out, or for a Flash: its glow at the hit,
    no Fade In, no Markers and its `tau`; `shine` is how much light either takes in this theme at this Exposure. A Flash keeps `flash` for a skin from a file, which glows through `mm_flash`.
    """
    theme = context['reactions']
    look = piece_look(piece, context)
    preset = look['onHit']
    # `reads` is the Trigger its drivers read, so a skin built on another rebuilds
    reaction = {'preset': 'theme', 'press': 0.0, 'dip': 0.0, 'flash': 0.0, 'wobble': 0.0, 'frequency': DEFAULT_WOBBLE_HZ, 'reads': REACTION_SOURCE, 'tau': HIT_TAU}
    if preset not in REACTION_PRESETS:
        if piece.get('type') == 'windmill':
            reaction.update(flash=WINDMILL_FLASH)
            return reaction
        # A knob's lens lights up on every hit, like the reference's glowing red tops, in any theme
        knob = look['skin'] == 'platform:knob'
        reaction.update(press=theme.get('press', 0.0), dip=theme.get('dip', 0.0),
                        flash=DEFAULT_GLOW if knob else theme.get('flash', 0.0))
        return reaction
    reaction['preset'] = preset
    if preset == 'press':
        reaction.update(press=theme.get('press') or DEFAULT_PRESS, dip=theme.get('dip', 0.0))
    elif preset == 'wobble':
        reaction.update(wobble=DEFAULT_WOBBLE_DEGREES, frequency=DEFAULT_WOBBLE_HZ)
    elif preset == 'glow':
        # A Flash is gone after its Decay, as `Hit · pulse` is after `HIT_DECAY`
        strength = skin_catalog.hit_setting(look, 'glow', 'strength')
        reaction.update(flash=DEFAULT_GLOW * strength, tau=skin_catalog.hit_setting(look, 'glow', 'decay') / 5)
        reaction['lit'] = [FLASH_GLOW * strength, 0.0, [], reaction['tau']]
        reaction['shine'] = round(theme.get('shine', 1.0), 4)
    elif preset == 'lightUp':
        reaction['lit'] = [skin_catalog.hit_setting(look, 'lightUp', 'strength'), skin_catalog.hit_setting(look, 'lightUp', 'fadeIn'),
                           list(context.get('markers') or []) if look['litUntil'] == 'marker' else []]
        reaction['shine'] = round(theme.get('shine', 1.0), 4)
    return reaction


def decay(amount, tau=HIT_TAU):
    """`amount` at the hit, decaying as exp(-s / tau), where `s` is the seconds since it"""
    return '%s*exp(-s/%.4f)' % (amount, tau)


def wobble_expression(degrees, frequency):
    """Decaying oscillation in radians: zero at the hit, swinging at `frequency` as it decays"""
    if not degrees:
        return None
    return '%s*sin(%.6f*s)' % (decay('%.6f' % math.radians(degrees)), 2 * math.pi * frequency)


def drive(obj, path, index, holder, expression):
    """Adds a simple-expression driver reading the holder's `Hit · since` as `s`"""
    return drive_expression(obj, path, index, expression, [('s', holder, REACTION_SOURCE)])


def drive_expression(obj, path, index, expression, variables):
    """Adds a simple-expression driver whose `variables`, `(name, owner, Trigger)`, read Triggers of a holder or the Scene"""
    fcurve = obj.driver_add(path, index) if index >= 0 else obj.driver_add(path)
    write_driver(fcurve.driver, expression, variables)
    return fcurve


def write_driver(driver, expression, variables):
    driver.type = 'SCRIPTED'
    for variable in list(driver.variables):
        driver.variables.remove(variable)
    for name, owner, trigger in variables:
        variable = driver.variables.new()
        variable.name = name
        variable.type = 'SINGLE_PROP'
        variable.targets[0].id_type = 'SCENE' if isinstance(owner, bpy.types.Scene) else 'OBJECT'
        variable.targets[0].id = owner
        variable.targets[0].data_path = '["%s"]' % trigger
    driver.expression = expression


def is_edited(skin):
    """Whether the user changed an app-built skin since the app last wrote it"""
    stored = skin.get('mm_skin_print')
    if skin.get('mm_skin') == DEFAULT_SKIN:
        return skin.type != 'MESH' or (stored is not None and stored != fingerprint(skin))
    from . import assets
    return stored is not None and stored != assets.fingerprint(skin)


def user_offset(skin):
    """Local transform the user gave a skin root; skins are built with an identity root"""
    return (tuple(skin.location), tuple(skin.rotation_euler), tuple(skin.scale))


def apply_offset(skin, offset):
    if offset is None:
        return
    skin.location, skin.rotation_euler, skin.scale = offset


def fingerprint(skin):
    entries = []
    for obj in [skin, *sorted((child for child in skin.children), key=lambda child: child.get('mm_part', child.name))]:
        data = obj.data
        entries.append([
            obj.get('mm_part', 'root'),
            obj.type,
            data.name if data is not None else None,
            len(data.vertices) if obj.type == 'MESH' else 0,
            len(data.polygons) if obj.type == 'MESH' else 0,
            [material.name if material else None for material in (data.materials if obj.type == 'MESH' else [])],
            [modifier.type for modifier in obj.modifiers],
            len(obj.children),
        ])
    return hashlib.sha1(json.dumps(entries).encode()).hexdigest()[:16]


def skin_key(kind, entity, context):
    if kind == 'marble':
        # The body follows the Wall color of a project theme, so a wall edit rebuilds the marble
        look = marble_look(entity, context)
        values = ['marble', context['theme'], round(float(entity['radius']), 6), entity.get('color'),
                  themes.marble_look(context['theme'], entity.get('color') or '#d0d4dc')['body'],
                  look['skin'], look['colorSource'], look['glowColor'], look['variant']]
        # Only a Squash joins the key, so skins built before it stay current
        if squash_of(entity, context) is not None:
            values.append(['squash', *squash_of(entity, context)])
    else:
        frame = PieceFrame(entity, context)
        values = [
            'piece', context['theme'], entity.get('type', 'platform'), entity.get('color'),
            sorted((name, round(float(value), 6)) for name, value in (entity.get('params') or {}).items()),
            round(frame.wall_offset, 6), round(context['marbleRadius'], 6), round(frame.wall_y - frame.marble_y, 6),
            [[round(value, 5) for value in point] for point in frame.local_path()],
            [[[round(value, 5) for value in point] for point in wire] for wire in frame.local_wires()],
            math.copysign(1.0, frame.angle), sorted(piece_reaction(entity, context).items()), frame.skin,
            None if frame.note_pitch is None else int(round(frame.note_pitch)) % 12,
            frame.look['colorSource'], frame.look['glowColor'], frame.look['variant'],
        ]
        # Only a toy palette color joins the key, so skins built without one stay current
        if entity.get('toyColor'):
            values.append(['toy', entity['toyColor']])
        # Only set properties join the key, so skins built before they existed stay current
        if frame.look['properties']:
            values.append(sorted(frame.look['properties'].items()))
        # Only a set Glow joins the key, so skins built before project themes stay current
        if context.get('glow') is not None and frame.glows_as_neon:
            values.append(['glow', [round(value, 5) for value in context['glow']]])
        if frame.look['glowFrom'] is not None:
            values.append(['glowFrom', frame.look['glowFrom']])
    return hashlib.sha1(json.dumps(values).encode()).hexdigest()[:16]


def remove_object(obj):
    for child in list(obj.children):
        remove_object(child)
    data = obj.data
    bpy.data.objects.remove(obj)
    if data is not None and getattr(data, 'users', 1) == 0 and isinstance(data, bpy.types.Mesh):
        bpy.data.meshes.remove(data)


# Building


def _create(holder, kind, entity, collection, context):
    spec = shared_spec(kind, entity, context, skin_key(kind, entity, context))
    skin = bpy.data.objects.new(holder.name + ' skin', spec['root'])
    collection.objects.link(skin)
    skin.parent = holder
    skin.matrix_parent_inverse.identity()
    skin['mm_skin'] = DEFAULT_SKIN
    skin['mm_owner'] = OWNER
    if kind == 'marble':
        add_visibility(skin, holder)
    add_root_flash(skin, holder, spec.get('flash', 0.0), spec.get('tau', HIT_TAU))
    if spec.get('lit') and spec['lit']['root']:
        add_lit(skin, holder, spec['lit'])
    if kind == 'marble':
        sync_squash(skin, holder, entity, context)
    for part_spec in spec['parts']:
        _add_part(skin, holder, part_spec, collection, entity, context)
    skin['mm_skin_key'] = skin_key(kind, entity, context)
    skin['mm_skin_print'] = fingerprint(skin)
    return skin


def _add_part(skin, holder, spec, collection, entity, context):
    part = bpy.data.objects.new(skin.name + ' ' + spec['role'], spec['mesh'])
    if collection is not None:
        collection.objects.link(part)
    part.parent = skin
    part.matrix_parent_inverse.identity()
    part['mm_part'] = spec['role']
    part['mm_owner'] = OWNER
    part['mm_flash'] = 0.0
    if spec.get('reactive') and holder is not None:
        reaction = piece_reaction(entity, context)
        add_reaction(part, holder, float(entity.get('angle', 0.0)), reaction)
        if reaction.get('lit'):
            add_lit(part, holder, lit_of(entity, context, reaction))
    return part


def lit_of(piece, context, reaction):
    """A Light Up or a Flash as `add_lit` takes it: what it lights in is the skin's own color (None), its marble's, or a
    Glow Color, and `gain` is how much light that takes in this theme"""
    look = piece_look(piece, context)
    color = piece.get('color') if look['glowFrom'] == 'marble' else look['glowColor']
    strength, fade_in, markers, *tau = reaction['lit']
    return {'strength': strength, 'fadeIn': fade_in, 'markers': markers, 'tau': tau[0] if tau else None,
            'color': parse_color(color) if color else None, 'gain': reaction['shine']}


def add_reaction(part, holder, angle, reaction):
    """Bar reaction on each hit: a press along -z with a tilt around the bracket, a decaying wobble in the wall
    plane, or an emission flash. Every motion springs back as it decays; preset `none` adds no drivers."""
    if reaction.get('preset') == 'none':
        return
    tilt = math.radians(reaction.get('dip', 0.0)) * (-1.0 if angle >= 0 else 1.0)
    rotation = [decay('%.6f' % tilt)]
    wobble = wobble_expression(reaction.get('wobble', 0.0), reaction.get('frequency', DEFAULT_WOBBLE_HZ))
    if wobble:
        rotation.append(wobble)
    # A Light Up and a Flash shine through `mm_lit`, so the part's own flash stays dark
    flash = 0.0 if reaction.get('lit') else reaction.get('flash', 0.0)
    expressions = (decay('-%.6f' % reaction.get('press', 0.0)), ' + '.join(rotation), decay('%.4f' % flash, reaction.get('tau', HIT_TAU)))
    for (path, index), expression in zip(REACTION_PATHS, expressions):
        drive(part, path, index, holder, expression)


def shared_spec(kind, entity, context, key):
    """The meshes of a skin, built once per apply for every body whose skin builds the same: bodies wearing the same
    unedited skin with the same settings and size share mesh data, as Blender's linked duplicates do. Reactions stay
    per object: drivers on each object read its own holder's `Hit · since`, and materials read the object's `mm_flash`."""
    share = key
    if kind == 'piece':
        frame = PieceFrame(entity, context)
        # A gift's paper is picked per piece, so it joins what has to match
        if frame.style == 'gift':
            share = key + ':' + str(GIFT_PAPERS.index(frame.pick(GIFT_PAPERS)))
    cache = context.setdefault('sharedSpecs', {})
    spec = cache.get(share)
    if spec is None:
        spec = build_spec(kind, entity, context)
        cache[share] = spec
    return spec


def build_spec(kind, entity, context):
    if kind == 'marble':
        return {'root': marble_mesh(entity, context), 'parts': []}
    piece_type = entity.get('type', 'platform')
    frame = PieceFrame(entity, context)
    builder = {'platform': platform_spec, 'rail': rail_spec, 'tunnel': tunnel_spec, 'windmill': windmill_spec,
               'bowl': bowl_spec}.get(piece_type, platform_spec)
    spec = builder(frame, entity)
    meshes = [spec['root'], *(part['mesh'] for part in spec['parts'])]
    reaction = piece_reaction(entity, context)
    # On Hit: Light Up and Flash light the part that takes the hit, or the whole of a skin without one
    if reaction.get('lit'):
        reactive = [part['mesh'] for part in spec['parts'] if part.get('reactive')]
        spec['lit'] = {**lit_of(entity, context, reaction), 'root': not reactive}
        _swap_materials(reactive or meshes, skin_materials.lit_ready)
    # Glow Color, or the marble's color with Glow Color: Marble, for what glows by itself; a Light Up and a Flash have
    # it per object
    glow = entity.get('color') if frame.look['glowFrom'] == 'marble' else frame.look['glowColor']
    if glow and not reaction.get('lit'):
        _swap_materials(meshes, lambda material: skin_materials.glow_tinted(material, glow))
    return spec


def _swap_materials(meshes, swap):
    for mesh in meshes:
        for index, material in enumerate(mesh.materials):
            mesh.materials[index] = swap(material)


def piece_look(piece, context):
    return skin_catalog.resolve_look(context['theme'], context.get('parts'), piece.get('type', 'platform'), piece.get('skin'))


def marble_look(marble, context):
    return skin_catalog.resolve_look(context['theme'], context.get('parts'), 'marble', marble.get('skin'))


# Platform skins: plain bars in a finish, and devices. `device` is a chrome housing with a grille and a dome between end
# blocks in a bar finish (`device-copper` starts with copper, Variant picks another), `key` a dark housing with a white
# key that presses, `knob` a dark housing with a red lens that glows on every hit.
BAR_FINISHES = ('gold', 'silver', 'copper', 'dark')
DEVICES = ('device', 'key', 'knob')
KNOB_GLOW = (0.9, 0.02, 0.012)
# Color: Skin on a glowing skin, which has no marble to take its color from
GLOW_SKIN_COLOR = '#39c8ff'


def device_parts(skin):
    """(device, trim finish) of a platform skin's name; a plain bar has no device"""
    device, _, trim = skin.partition('-')
    if device not in DEVICES:
        return None, skin
    return device, trim or 'gold'


class PieceFrame:
    """Dimensions of a piece in its holder's local frame"""

    def __init__(self, piece, context):
        self.params = {name: float(value) for name, value in (piece.get('params') or {}).items()}
        self.depth = self.params.get('depth', DEFAULT_PIECE_DEPTH)
        self.wall_offset = float(piece.get('wallOffset', 0.0))
        self.wall_y = self.wall_offset + self.depth / 2
        self.context = context
        self.marble_radius = context['marbleRadius']
        self.marble_y = self.wall_y - context.get('pathDepth', self.marble_radius + MARBLE_WALL_GAP)
        self.angle = float(piece.get('angle', 0.0))
        position = piece.get('position') or {'x': 0.0, 'y': 0.0}
        self.origin = (float(position['x']), float(position['y']))
        self.path = [(float(point['x']), float(point['y'])) for point in (piece.get('path') or [])]
        # A Rail's several paths, top first
        self.wires = [[(float(point['x']), float(point['y'])) for point in wire] for wire in (piece.get('paths') or [])]
        self.color = piece.get('color') or '#c8b89a'
        # Pegboard's toy palette color the app chose for the piece (`toyColor` in display-colors.ts), its marble's color without one
        self.toy_color = piece.get('toyColor') or self.color
        self.look = piece_look(piece, context)
        self.piece_id = str(piece.get('id') or '')
        self.skin = self.look['skin']
        self.style = self.skin.split(':', 1)[1]
        self.glows_as_neon = self.style in ('neon', 'glow')
        self.color_source = self.look['colorSource']
        # Color: By Note: a platform that plays a note takes its pitch class color; without a note it takes its marble's
        pitch = piece.get('notePitch')
        self.note_pitch = float(pitch) if self.color_source == 'note' and isinstance(pitch, (int, float)) else None
        self.device, self.trim = device_parts(self.style)
        if self.device == 'device' and self.look['variant'] in BAR_FINISHES:
            self.trim = self.look['variant']

    def metal(self, fallback):
        """Material of a skin's metal: its own with Color: Skin, its note's or a metal in the marble's color otherwise"""
        if self.note_pitch is not None:
            return themes.note_material(self.note_pitch)
        return skin_materials.tinted_metal_material(self.color) if self.color_source != 'skin' else fallback

    def toy(self):
        """Material of a matte soft-plastic toy part: its note's color, the toy palette's for Pegboard and Wood skins, the
        marble's own for None, or bare wood with Color: Skin"""
        if self.note_pitch is not None:
            return themes.note_material(self.note_pitch)
        if self.color_source == 'skin':
            return themes.wood_material()
        return themes.toy_material(self.toy_color if self.style in ('pegboard', 'wood') else self.color)

    def toy_wood(self, own):
        """Material of varnished wood: `own` with Color: Skin, painted in its note's or marble's color otherwise"""
        if self.note_pitch is not None:
            return themes.note_material(self.note_pitch)
        return own if self.color_source == 'skin' else themes.flat_material(self.color, 0.25, 0.8)

    def wrap(self, own):
        """Material of a Gift's paper: `own` with Color: Skin, its note's or its marble's color otherwise"""
        if self.note_pitch is not None:
            return themes.note_material(self.note_pitch)
        return skin_materials.paper_material(own if self.color_source == 'skin' else self.color)

    def pick(self, choices, salt=''):
        """One of `choices` for this piece, the same on every apply"""
        digest = hashlib.sha1((self.piece_id + salt).encode()).digest()
        return choices[digest[0] % len(choices)]

    def ribbon(self, own=None):
        """Ribbon Color: the piece's own, or the skin's, which `own` gives when it goes with the paper"""
        color = self.look['properties'].get('Ribbon Color')
        valid = isinstance(color, str) and len(color) == 7 and color.startswith('#')
        return skin_materials.paper_material(color if valid else own or RIBBON_COLOR, 0.24, 0.7)

    def to_local(self, point):
        dx, dy = point[0] - self.origin[0], point[1] - self.origin[1]
        cos, sin = math.cos(self.angle), math.sin(self.angle)
        return dx * cos + dy * sin, -dx * sin + dy * cos

    def local_path(self):
        return [self.to_local(point) for point in self.path]

    def local_wires(self):
        return [[self.to_local(point) for point in wire] for wire in self.wires]

    def offset_path(self, distance):
        """World path pushed `distance` along its upward normal, in local wall coordinates"""
        result = []
        for index, point in enumerate(self.path):
            previous = self.path[max(0, index - 1)]
            following = self.path[min(len(self.path) - 1, index + 1)]
            tx, ty = following[0] - previous[0], following[1] - previous[1]
            length = math.hypot(tx, ty) or 1.0
            nx, ny = -ty / length, tx / length
            if ny < 0:
                nx, ny = -nx, -ny
            result.append(self.to_local((point[0] + nx * distance, point[1] + ny * distance)))
        return result


RIBBON_COLOR = '#d9a520'
# Gift: a color of its own per piece, so a run of them reads as a pile of presents
# (paper, ribbon)
GIFT_PAPERS = (('#a01522', RIBBON_COLOR), ('#14603a', RIBBON_COLOR), ('#ece4d2', '#a81a26'), ('#a01522', RIBBON_COLOR), ('#14603a', '#ece4d2'))
# Height of a Gift at the 16 mm marble of the Marble Race Kit: its top face is the contact surface
PRESENT_HEIGHT = 0.017


def present_box(frame, length, thickness):
    """(depth, y of the middle, top, bottom) of a box that stands on the wall and whose top face is the collider's"""
    k = frame.marble_radius / 0.008
    depth = frame.depth
    top = thickness / 2
    return depth, frame.wall_y - 0.0004 - depth / 2, top, top - max(thickness * 1.15, PRESENT_HEIGHT * k)


def add_bow(builder, center, k, material):
    """A ribbon bow on a box's front face, below the top so the marble's surface stays clear: two loops, a knot, two tails"""
    x, y, z = center
    for side in (-1, 1):
        loop = []
        for step in range(11):
            angle = 2 * math.pi * step / 10
            reach = 0.5 - 0.5 * math.cos(angle)
            loop.append((x + side * 0.0088 * k * reach, y - 0.0024 * k * reach, z + 0.0034 * k * math.sin(angle) + 0.0008 * k * reach))
        builder.tube(loop, 0.0011 * k, material=material, sides=6)
        builder.tube([(x, y, z), (x + side * 0.0028 * k, y - 0.0006 * k, z - 0.0034 * k), (x + side * 0.0052 * k, y - 0.0004 * k, z - 0.0058 * k)],
                     0.0009 * k, material=material, sides=6)
    builder.sphere(0.002 * k, (x, y - 0.0004 * k, z), material=material, segments=10, rings=6)


def wall_cleat(frame, length, bottom, k):
    """What holds a box to the wall: hidden behind it, so the box's parts alone press on a hit"""
    cleat = MeshBuilder()
    cleat.box((length * 0.3, 0.002 * k, 0.003 * k), (0.0, frame.wall_y - 0.001 * k, bottom + 0.004 * k))
    return cleat.to_mesh('MM cleat', [themes.plastic_material('cleat', (0.2, 0.2, 0.2), 0.6)])


def gift_spec(frame, length, thickness):
    """A wrapped box with a ribbon round it both ways and a bow on its front face. The ribbon's top is the contact
    surface and nothing reaches above it."""
    k = frame.marble_radius / 0.008
    depth, y, top, bottom = present_box(frame, length, thickness)
    height = top - bottom
    middle = (top + bottom) / 2
    proud = 0.00025 * k
    band = min(max(length * 0.075, 0.003 * k), 0.0055 * k)
    box = MeshBuilder()
    # The paper's top lies a hair under the ribbon's, which is the contact surface
    box.box((length, depth, height - proud), (0.0, y, middle - proud / 2), bevel=0.0009 * k, segments=2)
    box.box((band, depth + proud * 2, height), (0.0, y, middle), bevel=0.0003 * k, segments=1, material=1)
    box.box((length + proud * 2, band, height), (0.0, y, middle), bevel=0.0003 * k, segments=1, material=1)
    front = y - depth / 2 - proud
    add_bow(box, (0.0, front - 0.0002 * k, top - 0.0056 * k), k, 1)
    paper, ribbon = frame.pick(GIFT_PAPERS)
    paper = frame.wrap(paper)
    return {
        'root': wall_cleat(frame, length, bottom, k),
        'parts': [{'role': 'bar', 'mesh': box.to_mesh('MM gift', [paper, frame.ribbon(ribbon)]), 'reactive': True}],
    }


def add_feet(builder, length, back, front, underside, k, material=0):
    """Four small feet near a plate's corners, under its contact surface"""
    radius = 0.0028 * k
    height = 0.006 * k
    inset = min(0.0045 * k, length * 0.2, (back - front) * 0.2)
    for x in (-length / 2 + inset, length / 2 - inset):
        for y in (front + inset, back - inset):
            builder.cylinder(radius, height, (x, y, underside - height / 2), axis='Z', bevel=0.0005 * k, segments=16)


# Polished skins: plates and devices with a studio painted into their reflections. Eevee mirrors only the soft room, so the
# highlights here are added as light: every face shows what it mirrors of these lights in world space, so plates at
# different angles catch them differently and a press sweeps a highlight across the top.
# Each light: direction, dot range from its edge to its middle, strength.
STUDIO_LIGHTS = (
    ((-0.12, 0.72, 0.68), 0.9985, 0.9995, 6.0),
    ((0.46, 0.80, 0.38), 0.9985, 0.9995, 7.0),
    ((-0.55, -0.45, 0.70), 0.998, 0.9992, 5.0),
    ((0.85, -0.50, -0.15), 0.998, 0.9992, 3.0),
)
# The room around them by the mirrored direction's height: dark floor, wall color, pale ceiling
STUDIO_ROOM = ((0.0, 0.03), (0.42, 0.05), (0.50, 0.14), (0.70, 0.07), (0.835, 0.10), (0.85, 1.6), (0.865, 0.14), (1.0, 0.16))
# How far a face's mirror direction swings per meter along it, so flat faces show gradients like a slightly crowned plate
STUDIO_CROWN = (6.0, 7.0, 6.0)
POLISHED_METALS = {
    'gold': ((0.90, 0.54, 0.15), 0.12),
    'copper': ((0.86, 0.30, 0.13), 0.14),
    'chrome': ((0.82, 0.84, 0.88), 0.07),
    'steel': ((0.20, 0.21, 0.23), 0.22),
}
POLISHED_PAINTS = {
    'housing': ((0.045, 0.055, 0.08), 0.2),
    'key': ((0.60, 0.62, 0.64), 0.16),
    'hazard': ((0.95, 0.60, 0.02), 0.2),
    'black': ((0.012, 0.012, 0.014), 0.2),
    'wood': ((0.40, 0.125, 0.035), 0.2),
}
WOOD_DARK = (0.17, 0.045, 0.014, 1.0)
# How deep a skin's body gets, per kit size: a deeper piece stands out on a long post instead. 15 cm at the default kit,
# so a default platform is one chunky body from the wall out, as the reference's plates read, rather than a slab on a
# thin post
POST_BODY_DEPTH = 0.1
PAINT_SHEEN = 0.34


def studio_light(tree):
    """Color of the studio in the direction this surface mirrors"""
    geometry = tree.nodes.new('ShaderNodeNewGeometry')
    view = tree.nodes.new('ShaderNodeVectorMath')
    view.operation = 'SCALE'
    tree.links.new(geometry.outputs['Incoming'], view.inputs[0])
    view.inputs['Scale'].default_value = -1.0
    mirror = tree.nodes.new('ShaderNodeVectorMath')
    mirror.operation = 'REFLECT'
    tree.links.new(view.outputs[0], mirror.inputs[0])
    tree.links.new(geometry.outputs['Normal'], mirror.inputs[1])
    coordinates = tree.nodes.new('ShaderNodeTexCoord')
    crown = tree.nodes.new('ShaderNodeVectorMath')
    crown.operation = 'MULTIPLY'
    tree.links.new(coordinates.outputs['Object'], crown.inputs[0])
    crown.inputs[1].default_value = STUDIO_CROWN
    swing = tree.nodes.new('ShaderNodeVectorMath')
    swing.operation = 'ADD'
    tree.links.new(mirror.outputs[0], swing.inputs[0])
    tree.links.new(crown.outputs[0], swing.inputs[1])
    unit = tree.nodes.new('ShaderNodeVectorMath')
    unit.operation = 'NORMALIZE'
    tree.links.new(swing.outputs[0], unit.inputs[0])
    direction = unit.outputs[0]
    height = tree.nodes.new('ShaderNodeSeparateXYZ')
    tree.links.new(direction, height.inputs[0])
    room = tree.nodes.new('ShaderNodeValToRGB')
    elements = room.color_ramp.elements
    elements[0].position, elements[1].position = STUDIO_ROOM[0][0], STUDIO_ROOM[-1][0]
    elements[0].color = (*[STUDIO_ROOM[0][1]] * 3, 1.0)
    elements[1].color = (*[STUDIO_ROOM[-1][1]] * 3, 1.0)
    for position, value in STUDIO_ROOM[1:-1]:
        elements.new(position).color = (value, value, value * 1.04, 1.0)
    tree.links.new(skin_materials._math(tree, 'ADD', skin_materials._math(tree, 'MULTIPLY', height.outputs['Z'], 0.5), 0.5), room.inputs['Fac'])
    color = room.outputs['Color']
    for aim, low, high, strength in STUDIO_LIGHTS:
        dot = tree.nodes.new('ShaderNodeVectorMath')
        dot.operation = 'DOT_PRODUCT'
        tree.links.new(direction, dot.inputs[0])
        dot.inputs[1].default_value = Vector(aim).normalized()
        amount = skin_materials._math(tree, 'MULTIPLY', skin_materials._range(tree, dot.outputs['Value'], low, high), strength)
        color = skin_materials._add_vectors(tree, color, skin_materials._scale(tree, skin_materials._white(tree), amount))
    return color


def polished_material(name):
    """A key of POLISHED_METALS or POLISHED_PAINTS: a mirror tinted by the metal, or the Fresnel sheen of a clear coat over paint"""
    is_metal = name in POLISHED_METALS
    color, roughness = (POLISHED_METALS if is_metal else POLISHED_PAINTS)[name]

    def build(material):
        tree = material.node_tree
        nodes, links = tree.nodes, tree.links
        principled = themes._principled(material)
        base = (*color, 1.0)
        material.diffuse_color = base
        themes._set(principled, 'Base Color', base)
        themes._set(principled, 'Metallic', 1.0 if is_metal else 0.0)
        themes._set(principled, 'Roughness', roughness)
        themes._set(principled, 'Coat Weight', 0.0 if is_metal else 1.0)
        themes._set(principled, 'Coat Roughness', 0.04)
        themes._flash_emission(material, base)
        tint = nodes.new('ShaderNodeVectorMath')
        tint.operation = 'MULTIPLY'
        links.new(studio_light(tree), tint.inputs[0])
        if is_metal:
            tint.inputs[1].default_value = color
        else:
            weight = nodes.new('ShaderNodeLayerWeight')
            weight.inputs['Blend'].default_value = PAINT_SHEEN
            tint.inputs[1].default_value = (1.0, 1.0, 1.0)
            scale = nodes.new('ShaderNodeVectorMath')
            scale.operation = 'SCALE'
            links.new(tint.outputs[0], scale.inputs[0])
            links.new(weight.outputs['Fresnel'], scale.inputs['Scale'])
        if name == 'wood':
            add_wood_grain(tree, principled, base)
        studio = nodes.new('ShaderNodeEmission')
        links.new((tint if is_metal else scale).outputs[0], studio.inputs['Color'])
        add = nodes.new('ShaderNodeAddShader')
        links.new(principled.outputs[0], add.inputs[0])
        links.new(studio.outputs[0], add.inputs[1])
        links.new(add.outputs[0], nodes['Material Output'].inputs['Surface'])
    return skin_materials._new('MM · polished ' + name, build)


def add_wood_grain(tree, principled, base):
    """Long grain along the plate, which runs along the piece's y"""
    coordinates = tree.nodes.new('ShaderNodeTexCoord')
    mapping = tree.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (70.0, 7.0, 70.0)
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.0
    noise.inputs['Detail'].default_value = 5.0
    noise.inputs['Distortion'].default_value = 0.6
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    elements = ramp.color_ramp.elements
    elements[0].position, elements[0].color = 0.38, WOOD_DARK
    elements[1].position, elements[1].color = 0.6, base
    tree.links.new(coordinates.outputs['Object'], mapping.inputs['Vector'])
    tree.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
    tree.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    tree.links.new(ramp.outputs['Color'], principled.inputs['Base Color'])


def post_standoff(frame, k, base):
    """How far a skin's body stands off the wall: `base`, or what a depth past POST_BODY_DEPTH adds as a long post, so a
    deep bar keeps its size and stands out on the post. The body still reaches past the marble's path."""
    longest = frame.wall_y - frame.marble_y - frame.marble_radius * 1.3
    return max(base, min(frame.depth - POST_BODY_DEPTH * k, longest))


def add_post(builder, frame, back, z, k, material):
    """The post from the wall to a body that stands off it, when the depth asks for a long one"""
    length = frame.wall_y - back
    if length > 0.01 * k:
        builder.cylinder(0.0024 * k, length, (0.0, frame.wall_y - length / 2, z), axis='Y', material=material, segments=16)


def polished_frame(frame, thickness):
    """Dimensions every polished skin shares: back at the wall stub, front toward the camera, the contact's top face"""
    k = frame.marble_radius / 0.008
    standoff = post_standoff(frame, k, 0.002 * k)
    back = frame.wall_y - standoff
    front = back - max(frame.depth - standoff, 0.001)
    return k, back, front, thickness / 2


def add_wheels(builder, length, back, front, z, k, tire=0, hub=1):
    """A small wheel on each side at both ends of a plate, half hidden under it"""
    radius = min(0.0026 * k, (back - front) * 0.12)
    width = min(0.0024 * k, length * 0.1)
    inset = radius * 1.5
    for x in (-length / 2 + width * 0.3, length / 2 - width * 0.3):
        for y in (front + inset, back - inset):
            builder.cylinder(radius, width, (x, y, z), axis='X', material=tire, segments=20, bevel=width * 0.25)
            builder.cylinder(radius * 0.5, width * 1.15, (x, y, z), axis='X', material=hub, segments=14)


def plate_spec(frame, length, thickness, finish):
    """A thick plate with big rounded edges and a raised block at the camera's end, on a dark chassis with wheels. The
    plate's top is the contact surface."""
    k, back, front, top = polished_frame(frame, thickness)
    depth = back - front
    edge = min(0.0017 * k, thickness * 0.3, length * 0.2)
    chassis = MeshBuilder()
    chassis_height = thickness * 0.7
    underside = top - thickness * 0.85
    chassis.box((length * 0.8, depth * 0.92, chassis_height), ((0.0), (front + back) / 2, underside - chassis_height / 2 + edge),
                bevel=edge * 0.5, segments=2)
    add_wheels(chassis, length, back, front, underside - chassis_height * 0.45, k)
    chassis.cylinder(0.005 * k, 0.003 * k, (0.0, frame.wall_y - 0.0015 * k, underside - chassis_height / 2), axis='Y', material=1, bevel=0.0006 * k)
    add_post(chassis, frame, back, underside - chassis_height / 2, k, 1)
    plate = MeshBuilder()
    block = min(0.0065 * k, depth * 0.16)
    plate.box((length, depth - block + edge, thickness * 0.85), (0.0, (front + block - edge + back) / 2, top - thickness * 0.425), bevel=edge, segments=4)
    # The raised block overhangs the plate a little on three sides
    trim = 0.0005 * k
    plate.box((length + 2 * trim, block, thickness), (0.0, front + block / 2, top - thickness / 2), bevel=edge, material=1, segments=4)
    own = polished_material(finish)
    trim_material = polished_material('gold' if finish in ('gold', 'wood') else finish)
    return {
        'root': chassis.to_mesh('MM chassis', [polished_material('black'), polished_material('steel')]),
        'parts': [{'role': 'bar', 'mesh': plate.to_mesh('MM plate', [frame.metal(own) if finish != 'wood' else frame.toy_wood(own), trim_material]), 'reactive': True}],
    }


def chrome_device_spec(frame, length, thickness):
    """A gold pad under the marble's path that presses, and toward the camera a chrome body with a ball housing, hazard
    ribs and a gold end block. The body stays clear of the path, so only the pad meets the marble."""
    k, back, front, top = polished_frame(frame, thickness)
    edge = min(0.0014 * k, thickness * 0.25, length * 0.18)
    pad_front = max(frame.marble_y - frame.marble_radius * 1.3, front + (back - front) * 0.25)
    span = pad_front - front
    radius = min(length * 0.42, thickness * 1.05)
    axis_z = top - radius - 0.0004 * k
    body = MeshBuilder()
    block = min(0.0055 * k, span * 0.2)
    body_front = front + block * 0.8
    # Chassis the length of the piece
    body.box((length * 0.7, back - front, thickness * 0.5), (0.0, (front + back) / 2, axis_z - radius * 0.45), bevel=edge * 0.5, material=3, segments=2)
    body.cylinder(radius * 0.7, pad_front - body_front, (0.0, (pad_front + body_front) / 2, axis_z), axis='Y', material=0, segments=24)
    # Side rails make the body an open cage around the shaft
    for side in (-1, 1):
        body.box((length * 0.09, pad_front - body_front, thickness * 0.34), (side * length * 0.44, (pad_front + body_front) / 2, axis_z + radius * 0.2),
                 bevel=length * 0.02, material=1, segments=2)
    ball = min(radius, span * 0.24)
    ball_y = pad_front - ball * 1.2
    collar = min(0.0013 * k, span * 0.04)
    for side in (-1, 1):
        body.cylinder(radius * 0.82, collar, (0.0, ball_y + side * (ball * 0.9 + collar * 0.5), axis_z), axis='Y', material=1, segments=24, bevel=collar * 0.3)
    body.sphere(ball, (0.0, ball_y, axis_z), material=0, segments=24, rings=14)
    ribs_back = ball_y - ball * 1.15
    ribs = 8
    pitch = max(ribs_back - body_front, 0.0) / ribs
    for index in range(ribs if pitch > 0.0008 else 0):
        y = body_front + pitch * (index + 0.5)
        body.cylinder(radius * 0.92, pitch * 0.82, (0.0, y, axis_z), axis='Y', material=2 if index % 2 else 4, segments=24, bevel=pitch * 0.12)
    body.box((length, block, thickness * 1.1), (0.0, front + block / 2, top - thickness * 0.55), bevel=edge, material=1, segments=4)
    add_wheels(body, length, back, front, axis_z - radius * 0.55, k, tire=4, hub=0)
    body.cylinder(0.005 * k, 0.003 * k, (0.0, frame.wall_y - 0.0015 * k, axis_z - radius * 0.45), axis='Y', material=3, bevel=0.0006 * k)
    add_post(body, frame, back, axis_z - radius * 0.45, k, 3)
    pad = MeshBuilder()
    pad.box((length, back - pad_front, thickness * 0.8), (0.0, (back + pad_front) / 2, top - thickness * 0.4), bevel=edge, segments=4)
    # Thin gold strips along the pad's long sides, flush with its top, so it reads as a dark plate with bright edges
    strip = length * 0.09
    for side in (-1, 1):
        pad.box((strip, back - pad_front, thickness * 0.82), (side * (length - strip) / 2, (back + pad_front) / 2, top - thickness * 0.41), bevel=strip * 0.25, material=1, segments=2)
    # A grille of chrome slats across it, just proud of its top
    slats = 7
    slat_pitch = (back - pad_front) / slats
    for index in range(slats):
        pad.box((length - 2.4 * strip, slat_pitch * 0.42, 0.0005 * k), (0.0, pad_front + slat_pitch * (index + 0.5), top), bevel=0.0001 * k, material=2)
    gold = polished_material('gold')
    materials = [polished_material('chrome'), gold, polished_material('hazard'), polished_material('steel'), polished_material('black')]
    return {
        'root': body.to_mesh('MM chrome device', materials),
        'parts': [{'role': 'bar', 'mesh': pad.to_mesh('MM pad', [frame.metal(polished_material('steel')), gold, polished_material('chrome')]), 'reactive': True}],
    }


def dark_housing_spec(frame, length, thickness):
    """A slate housing, chamfered toward the camera, with a chrome-ringed lens and a long white key over the marble's
    path that presses. The key's top is the contact surface; the housing sits just below it."""
    k, back, front, top = polished_frame(frame, thickness)
    depth = back - front
    edge = min(0.0018 * k, thickness * 0.25, length * 0.2)
    height = thickness * 1.9
    housing_top = top - 0.0007 * k
    body = MeshBuilder()
    body.box((length, depth, height), (0.0, (front + back) / 2, housing_top - height / 2), bevel=edge, segments=4)
    key_front = front + depth * 0.3
    key_width = length * 0.74
    ring = min(length * 0.26, depth * 0.11)
    ring_y = front + depth * 0.15
    body.cylinder(ring, 0.0012 * k, (0.0, ring_y, housing_top), axis='Z', material=1, segments=32, bevel=0.0004 * k)
    body.cylinder(ring * 0.68, 0.0015 * k, (0.0, ring_y, housing_top + 0.0001 * k), axis='Z', material=2, segments=24)
    body.cylinder(0.0035 * k, 0.003 * k, (0.0, frame.wall_y - 0.0015 * k, housing_top - height / 2), axis='Y', material=1, bevel=0.0005 * k)
    add_post(body, frame, back, housing_top - height / 2, k, 1)
    key = MeshBuilder()
    key_height = 0.0022 * k
    key.box((key_width, back - key_front - 0.001 * k, key_height), (0.0, (back - 0.001 * k + key_front) / 2, top - key_height / 2), bevel=min(0.0008 * k, key_height * 0.4), segments=3)
    return {
        'root': body.to_mesh('MM housing', [polished_material('housing'), polished_material('chrome'), polished_material('black')]),
        'parts': [{'role': 'bar', 'mesh': key.to_mesh('MM key', [frame.metal(polished_material('key'))]), 'reactive': True}],
    }


def polished_spec(frame, length, thickness):
    """The builder of a polished skin, or None for any other"""
    if frame.style == 'chrome-device':
        return chrome_device_spec(frame, length, thickness)
    if frame.style == 'dark-housing':
        return dark_housing_spec(frame, length, thickness)
    if frame.style.startswith('plate-'):
        return plate_spec(frame, length, thickness, frame.style.split('-', 1)[1])
    return None


SHEET_LIP = math.radians(14)


def sheet_bar_spec(frame, length, thickness):
    """The plain metal bar, Gold, Copper, Silver and Dark: a thin sheet whose end toward the camera bends down over a
    chrome bumper, on a dark chassis with a wheel at each corner, as the reference's pieces. The sheet's top is the
    collider's contact surface and nothing rises past it."""
    chrome = themes.chrome_material()
    metal = frame.metal(themes.bar_material(frame.style))
    # Chassis parts scale with the kit, measured against the 16 mm marble of the Marble Race Kit
    k = frame.marble_radius / 0.008
    standoff = post_standoff(frame, k, 0.0025 * k)
    bar_depth = max(frame.depth - standoff, 0.001)
    back = frame.wall_y - standoff
    front = back - bar_depth
    top = thickness / 2
    sheet = max(thickness * 0.5, 0.0015)
    sheet_z = top - sheet / 2
    lip = min(bar_depth * 0.14, 0.012 * k)
    bar = MeshBuilder()
    bar.box((length, bar_depth - lip, sheet), (0.0, (back + front + lip) / 2, sheet_z), bevel=sheet * 0.35, segments=2)
    # The lip bends down over the bumper, hinged on the sheet's top front edge, so nothing rises past the contact surface
    hinge_y = lip / 2 * math.cos(SHEET_LIP) - sheet / 2 * math.sin(SHEET_LIP)
    hinge_z = lip / 2 * math.sin(SHEET_LIP) + sheet / 2 * math.cos(SHEET_LIP)
    bar.box((length, lip, sheet), (0.0, front + lip - hinge_y, top - hinge_z), bevel=sheet * 0.35, segments=2, tilt=SHEET_LIP)
    # Rolled edges along the long sides: thin bright lines in the film, flush with the top
    rail = min(length * 0.08, sheet * 0.6)
    for side in (-1, 1):
        bar.cylinder(rail * 0.5, bar_depth - lip, (side * (length - rail) / 2, (back + front + lip) / 2, top - rail * 0.5), axis='Y', material=1, segments=12)
    underside = top - sheet
    chassis = MeshBuilder()
    body_height = max(thickness * 0.55, 0.003 * k)
    body_width = length * 0.7
    body_depth = bar_depth * 0.82
    body_y = front + lip * 0.6 + body_depth / 2
    chassis.box((body_width, body_depth, body_height), (0.0, body_y, underside - body_height / 2), bevel=body_height * 0.2, segments=2)
    # Wheels at the corners stand a little outside the sheet, so the piece reads as a cart from above
    wheel = min(thickness * 0.5, bar_depth * 0.1)
    tread = min(0.0022 * k, length * 0.12)
    for x in (-(body_width + tread) / 2, (body_width + tread) / 2):
        for y in (front + lip + wheel * 1.3, back - wheel * 1.4):
            chassis.cylinder(wheel, tread, (x, y, underside - body_height + wheel * 0.3), axis='X', material=0, segments=20, bevel=tread * 0.3)
            chassis.cylinder(wheel * 0.45, tread * 1.3, (x, y, underside - body_height + wheel * 0.3), axis='X', material=1, segments=14)
    # A chrome bumper across the front, just under the lip
    chassis.cylinder(min(sheet * 0.9, 0.002 * k), length * 0.9, (0.0, front + lip * 0.45, underside - sheet * 0.5), axis='X', material=1, segments=16)
    # The post to the wall and the wall cleat it stands on, dark like the chassis so they stay quiet in the film
    block = min(standoff, 0.0025 * k) + 0.002 * k
    chassis.box((min(length * 0.5, 0.012 * k), block, 0.003 * k), (0.0, frame.wall_y - block / 2, underside - body_height / 2), bevel=0.0004 * k)
    add_post(chassis, frame, back, underside - body_height / 2, k, 0)
    return {
        'root': chassis.to_mesh('MM chassis', [polished_material('black'), chrome]),
        'parts': [{'role': 'bar', 'mesh': bar.to_mesh('MM bar', [metal, chrome]), 'reactive': True}],
    }


def platform_spec(frame, piece):
    params = frame.params
    length = params.get('length', 0.06)
    thickness = params.get('thickness', 0.008)
    polished = polished_spec(frame, length, thickness)
    if polished is not None:
        return polished
    if frame.device is not None:
        return device_spec(frame, length, thickness)
    if frame.style == 'gift':
        return gift_spec(frame, length, thickness)
    if frame.style in BAR_FINISHES:
        return sheet_bar_spec(frame, length, thickness)
    if frame.style == 'neon':
        return neon_platform_spec(frame, length, thickness)
    return pegboard_platform_spec(frame, length, thickness)


# Air between a Pegboard platform's back edge and its wall foot, at the 8 mm marble
FOOT_CLEARANCE = 0.0006


def pegboard_platform_spec(frame, length, thickness):
    """Pegboard's and None's platform: a matte toy bar floating just off the wall, held by the birch rod along its
    underside, which runs on across the gap into a wall foot like a rail's posts (`wall_ball`). Its top face stays the
    collider's contact surface; only the strip by the wall is left open."""
    k = frame.marble_radius / 0.008
    # The rails' foot; the bar stands off far enough that the foot sits beside its back edge, not under it
    wire = CRADLE_WIRE * k
    foot = max(wire * 1.9, 0.0028)
    gap = min(foot * 1.55 + FOOT_CLEARANCE * k, frame.depth * 0.25)
    depth = frame.depth - gap
    bar = MeshBuilder()
    bar.box((length, depth, thickness), (0.0, frame.wall_y - gap - depth / 2, 0.0), bevel=min(thickness, depth) * 0.25)
    rod = MeshBuilder()
    under = -thickness / 2 - 0.003
    reach = gap + depth * 0.9
    rod.cylinder(0.0028, reach, (0.0, frame.wall_y - reach / 2, under), axis='Y', bevel=0.0006)
    wall_ball(rod, frame, 0.0, under, wire, material=0)
    return {
        'root': rod.to_mesh('MM peg', [themes.wood_material()]),
        'parts': [{'role': 'bar', 'mesh': bar.to_mesh('MM bar', [frame.toy()]), 'reactive': True}],
    }


def neon_platform_spec(frame, length, thickness):
    """Neon platform: a glossy deep-colored bar whose rounded edges are a glowing outline, on a dark peg. The
    outline is the bar's own bevel, so the top face stays the collider's contact surface."""
    body, trim = neon_colors(frame)
    bar = MeshBuilder()
    depth = frame.depth
    bar.box((length, depth, thickness), (0.0, frame.wall_y - depth / 2, 0.0), bevel=min(thickness, depth) * NEON_EDGE_SHARE, material=0)
    for face in bar.bm.faces:
        face.normal_update()
        # Flat faces point along an axis; the bevel's faces between them light up
        if max(abs(value) for value in face.normal) < 0.98:
            face.material_index = 1
    peg = MeshBuilder()
    peg.cylinder(0.0028, depth * 0.9, (0.0, frame.wall_y - depth * 0.45, -thickness / 2 - 0.0035), axis='Y', bevel=0.0006)
    add_feet(peg, length, frame.wall_y, frame.wall_y - depth, -thickness / 2, frame.marble_radius / 0.008)
    return {
        'root': peg.to_mesh('MM peg', [themes.neon_mount_material()]),
        'parts': [{'role': 'bar', 'mesh': bar.to_mesh('MM bar', [themes.neon_body_material(body), themes.neon_trim_material(trim)]),
                   'reactive': True}],
    }


# Width of a Neon platform's glowing edge as a share of the bar's thickness
NEON_EDGE_SHARE = 0.3


def neon_colors(frame):
    """(body, trim) linear colors of a glowing piece: its note's color with Color: By Note, its marble's with Color:
    Marble, the skin's own with Color: Skin, all pushed to full saturation; the trim is the brighter one"""
    source = themes.note_color(frame.note_pitch) if frame.note_pitch is not None else GLOW_SKIN_COLOR if frame.color_source == 'skin' else frame.color
    glow = frame.context.get('glow')
    return themes.neon_color(source, 0.16), tuple(glow) if glow is not None else themes.neon_color(source, 1.0)


def device_spec(frame, length, thickness):
    """Studio device skins on a short wall stub. The top face is the collider's contact surface; the housing reaches
    below the collider like a solid block. Seen from the follow camera the top and the face away from the wall show,
    so the detail sits there."""
    k = frame.marble_radius / 0.008
    standoff = post_standoff(frame, k, 0.002 * k)
    depth = max(frame.depth - standoff, 0.001)
    back = frame.wall_y - standoff
    front = back - depth
    middle = (front + back) / 2
    top = thickness / 2
    stub = MeshBuilder()
    stub.cylinder(0.005 * k, 0.0025 * k, (0.0, frame.wall_y - 0.00125 * k, top - thickness), axis='Y', bevel=0.0006 * k, segments=24)
    stub.cylinder(0.0022 * k, standoff + 0.002 * k, (0.0, back - 0.001 * k + standoff / 2, top - thickness), axis='Y', segments=16)
    add_feet(stub, length, back, front, top - thickness * 1.7, k)
    root = stub.to_mesh('MM stub', [themes.chrome_material()])
    body = MeshBuilder()
    if frame.device == 'device':
        # Harmonica-like: chrome housing, a row of grille slots on the front, a dome and end blocks in the trim finish
        height = thickness * 1.9
        end = min(0.012 * k, length * 0.16)
        body.box((length - 2 * end + 0.001 * k, depth * 0.94, height * 0.9), (0.0, middle, top - height * 0.45 - 0.0004 * k),
                 bevel=0.0012 * k, material=0)
        for side in (-1, 1):
            body.box((end, depth, height), (side * (length / 2 - end / 2), middle, top - height / 2), bevel=0.0022 * k,
                     material=1, segments=4)
        slots = 7
        span = (length - 2 * end) * 0.74
        for index in range(slots):
            x = -span / 2 + span * index / (slots - 1) - (length - 2 * end) * 0.06
            body.box((span / slots * 0.55, 0.0012 * k, height * 0.42), (x, front + 0.0004 * k, top - height * 0.52),
                     bevel=0.0003 * k, material=2)
        body.sphere(height * 0.3, (span / 2 + (length - 2 * end) * 0.02, front + 0.0006 * k, top - height * 0.5), material=0,
                    segments=24, rings=12)
        trim = frame.metal(themes.bar_material(frame.trim))
        materials = [themes.bar_material('silver'), trim, themes.slot_material()]
    elif frame.device == 'key':
        # Dark housing with a white key that runs over the top and down the front
        height = thickness * 2.0
        body.box((length, depth, height), (0.0, middle, top - 0.0012 * k - height / 2), bevel=0.0018 * k, material=0, segments=4)
        key_front = front - 0.0008 * k
        key_back = min(back - 0.002 * k, frame.marble_y + frame.marble_radius * 1.1)
        key_height = height * 0.42
        body.box((length * 0.66, key_back - key_front, key_height), (length * 0.06, (key_front + key_back) / 2, top - key_height / 2),
                 bevel=0.0009 * k, material=1, segments=3)
        key = frame.metal(themes.key_material())
        materials = [themes.housing_material(), key]
    else:
        # Dark knob housing with a red lens at its outer end
        height = thickness * 1.7
        body.box((length, depth, height), (0.0, middle, top - height / 2), bevel=0.0026 * k, material=0, segments=4)
        lens = min(length * 0.34, 0.016 * k)
        side = -1.0 if frame.angle >= 0 else 1.0
        body.box((lens, 0.0024 * k, height * 0.56), (side * (length / 2 - lens / 2 - 0.003 * k), front - 0.0004 * k, top - height / 2),
                 bevel=min(0.0011 * k, height * 0.25), material=1, segments=4)
        glow = themes.note_color(frame.note_pitch) if frame.note_pitch is not None else KNOB_GLOW if frame.color_source == 'skin' else parse_color(frame.color)[:3]
        materials = [themes.housing_material(), themes.glow_material(glow)]
    return {'root': root, 'parts': [{'role': 'bar', 'mesh': body.to_mesh('MM ' + frame.device, materials), 'reactive': True}]}


# Color: Skin of a Candy Rail
CANDY_COLOR = '#c8202c'


def rail_spec(frame, piece):
    if frame.wires:
        return rail_paths_spec(frame)
    params = frame.params
    physics_radius = params.get('radius', 0.0025)
    gap = params.get('gap', 0.01)
    k = frame.marble_radius / 0.008
    if frame.style == 'silver':
        return silver_rail_spec(frame, [frame.path], physics_radius, gap)
    # As thick as a Rail's generated wires, and posts every `post_indices` spacing along a long straight run
    radius = min(physics_radius, 0.0022 * k) if frame.style == 'chrome' else physics_radius * 0.8
    if frame.style == 'chrome':
        wire_material, post_material = frame.metal(themes.wire_material()), themes.wire_material()
    elif frame.style == 'candy':
        wire_material = skin_materials.candy_material(CANDY_COLOR if frame.color_source == 'skin' else frame.color)
        post_material = themes.chrome_material()
    elif frame.style == 'glow':
        # Glow rails are tube lights; dimmer than a platform's trim since they run long
        wire_material, post_material = themes.neon_trim_material(neon_colors(frame)[1], 1.6), themes.neon_mount_material()
    else:
        wire_material, post_material = frame.toy(), themes.wood_material()
    builder = MeshBuilder()
    if len(frame.path) >= 2:
        reach = frame.marble_radius + radius
        half = min(gap / 2, reach * 0.95)
        rise = math.sqrt(reach * reach - half * half)
        # Wire centers sit above the physics support line, toward the marble, so it rests between the two wires
        line = frame.offset_path(frame.marble_radius + physics_radius - rise)
        for side in (-1, 1):
            y = frame.marble_y + side * gap / 2
            builder.tube([(x, y, z) for x, z in line], radius, material=0, sides=10)
        dense = subdivided(line)
        # Ties run one wire radius under the wire centers, clear of the marble rolling between the wires
        ties = subdivided(frame.offset_path(frame.marble_radius + physics_radius - rise - radius))
        under = subdivided(frame.offset_path(frame.marble_radius + physics_radius - rise - 0.006))
        for index in post_indices(dense):
            x, z = ties[index]
            builder.tube([(x, frame.marble_y - gap / 2, z), (x, frame.marble_y + gap / 2, z)], radius * 0.8, material=1, sides=8)
            below = under[index]
            post = rounded_polyline([
                (below[0], frame.wall_y, below[1]),
                (below[0], frame.marble_y, below[1]),
                (x, frame.marble_y, z),
            ], 0.003)
            builder.tube(post, radius * 0.75, material=1, sides=8)
            wall_ball(builder, frame, below[0], below[1], radius)
    else:
        builder.box((0.02, gap, radius * 2), (0.0, frame.marble_y, 0.0))
    return {'root': builder.to_mesh('MM rail', [wire_material, post_material]), 'parts': []}


def wall_ball(builder, frame, x, z, radius, material=1):
    """The ball a rail's post ends in where it meets the wall, as on the reference shorts' wire tracks: the foot every
    Pegboard part stands on the wall with"""
    ball = max(radius * 1.9, 0.0028)
    builder.sphere(ball, (x, frame.wall_y - ball * 0.55, z), material=material, segments=14, rings=8)


# Wire radius of a Bowl and a Silver Rail at the 8 mm marble, and their ties' and posts' spacing
CRADLE_WIRE = 0.0018
CRADLE_TIES = 0.025
CRADLE_POSTS = 0.08


def wire_cradle(builder, frame, under, ties, half, radius, k, post=1):
    """The wire build of a Bowl and a Silver Rail: two wires along `under`, `half` to each side of the marble's plane,
    tied across every 2.5 cm at `ties` and held every 8 cm by a post straight back to the wall that ends in a wall foot.
    Where the marble runs so close to the wall that a foot would reach into its path, each post drops from its tie under
    the wires first and then runs back, as a Chrome Rail's do. Wires and ties are material 0, posts and feet `post`."""
    for offset in (-half, half):
        builder.tube([(x, frame.marble_y + offset, z) for x, z in under], radius, material=0, sides=10)
    for tie in post_indices(under, CRADLE_TIES * k):
        x, z = ties[tie]
        builder.tube([(x, frame.marble_y - half, z), (x, frame.marble_y + half, z)], radius * 0.7, material=0, sides=8)
    foot = max(radius * 1.9, 0.0028)
    is_near = frame.wall_y - frame.marble_y < frame.marble_radius + 2 * foot
    for index in post_indices(under, CRADLE_POSTS * k):
        x, z = under[index]
        if not is_near:
            builder.tube([(x, frame.marble_y + half, z), (x, frame.wall_y, z)], radius * 0.75, material=post, sides=8)
            wall_ball(builder, frame, x, z, radius, material=post)
            continue
        tx, tz = ties[index]
        # Down, away from the marble: from the wire line toward its ties
        length = math.hypot(tx - x, tz - z) or 1.0
        bx, bz = x + (tx - x) / length * 0.006 * k, z + (tz - z) / length * 0.006 * k
        builder.tube(rounded_polyline([(bx, frame.wall_y, bz), (bx, frame.marble_y, bz), (tx, frame.marble_y, tz)], 0.003), radius * 0.75,
                     material=post, sides=8)
        wall_ball(builder, frame, bx, bz, radius, material=post)


def silver_rail_spec(frame, lines, physics_radius, gap):
    """Silver Rail, Pegboard's rail: the end piece's build on every path of a rail, two satin silver wires tied across and
    held on birch posts with wall feet (`wire_cradle`), moved toward the marble so it rests between the wires and touches
    both where it touches the capsule. One path's wires keep its `gap`; a Curved Rail's or Switchback's bent wires turn
    toward the marble as the Bowl's do."""
    k = frame.marble_radius / 0.008
    radius = min(physics_radius, CRADLE_WIRE * k)
    reach = frame.marble_radius + radius
    half = min(gap / 2, reach * 0.95)
    setback = frame.marble_radius + physics_radius - math.sqrt(reach * reach - half * half)
    builder = MeshBuilder()
    paths = [line for line in lines if len(line) >= 2]
    points = [point for line in paths for point in line]
    center = (sum(x for x, _ in points) / len(points), sum(z for _, z in points) / len(points)) if points else (0.0, 0.0)
    for line in paths:
        if frame.wires:
            toward = marble_side(line, center)
            under, ties = offset_wire(line, setback * toward), offset_wire(line, (setback - radius) * toward)
        else:
            under, ties = frame.offset_path(setback), frame.offset_path(setback - radius)
        wire_cradle(builder, frame, subdivided(under, 0.005), subdivided(ties, 0.005), half, radius, k)
    if not paths:
        builder.box((0.02, gap, radius * 2), (0.0, frame.marble_y, 0.0))
    return {'root': builder.to_mesh('MM rail', [frame.metal(themes.satin_silver_material()), themes.wood_material()]), 'parts': []}


def rail_paths_spec(frame):
    """A Rail with several paths, in the same skins as one path. A path with a Switchback layout is one bent wire per
    leg (its wall, a rounded bend, the leg), then a short exit stop; each is a capsule of `radius` around its polyline
    that the marble rolls along and through the bends.

    Chrome draws every wire as a pair of thin chrome wires like the rails, one on each side of the marble's plane and
    moved toward the marble so it rests between them and touches both where it touches the capsule, with ties at the
    ends and posts to the wall at the ends and the bend. Silver is the Bowl's build on every wire (`silver_rail_spec`).
    Wood draws each wire as one toy-colored rod on the capsule line with wooden pegs to the wall at the same places, Glow
    as a tube light on dark posts."""
    wires = [wire for wire in frame.local_wires() if len(wire) >= 2]
    physics_radius = frame.params.get('radius', 0.0025)
    k = frame.marble_radius / 0.008
    if frame.style == 'silver':
        return silver_rail_spec(frame, wires, physics_radius, frame.params.get('gap', 1.25 * frame.marble_radius))
    builder = MeshBuilder()
    if not wires:
        builder.box((0.02, 0.01, 0.004), (0.0, frame.marble_y, 0.0))
        return {'root': builder.to_mesh('MM rail', [themes.chrome_material()]), 'parts': []}
    points = [point for wire in wires for point in wire]
    center = (sum(x for x, _ in points) / len(points), sum(z for _, z in points) / len(points))
    if frame.style != 'chrome':
        for wire in wires:
            builder.tube([(x, frame.marble_y, z) for x, z in wire], physics_radius * 0.9, material=0, sides=12)
            for x, z in (wire[index] for index in wire_post_indices(wire)):
                builder.cylinder(0.0028, frame.wall_y - frame.marble_y, (x, (frame.wall_y + frame.marble_y) / 2, z), axis='Y',
                                 material=1)
        if frame.style == 'glow':
            materials = [themes.neon_trim_material(neon_colors(frame)[1], 1.6), themes.neon_mount_material()]
        elif frame.style == 'candy':
            materials = [skin_materials.candy_material(CANDY_COLOR if frame.color_source == 'skin' else frame.color), themes.chrome_material()]
        else:
            materials = [frame.toy(), themes.wood_material()]
        return {'root': builder.to_mesh('MM rail', materials), 'parts': []}
    # Thicker than a single path's wires: several paths are seen from further away and their short legs must still read
    radius = min(physics_radius, 0.0022 * k)
    gap = frame.params.get('gap', 1.25 * frame.marble_radius)
    reach = frame.marble_radius + radius
    half = min(gap / 2, reach * 0.95)
    # Seen along the wire, the marble's center is the capsule's reach above the capsule line and a wire's reach from
    # each wire half the spread to its side, so the wire centers sit this much from the capsule line toward the marble
    setback = frame.marble_radius + physics_radius - math.sqrt(reach * reach - half * half)
    for wire in wires:
        toward = marble_side(wire, center)
        line = offset_wire(wire, setback * toward)
        # End ties run one wire radius under the wire centers, clear of the marble rolling between the wires
        ties = offset_wire(wire, (setback - radius) * toward)
        for side in (-1, 1):
            builder.tube([(x, frame.marble_y + side * half, z) for x, z in line], radius, material=0, sides=10)
        for index in wire_post_indices(line):
            x, z = line[index]
            if index in (0, len(line) - 1):
                tx, tz = ties[index]
                builder.tube([(tx, frame.marble_y - half, tz), (tx, frame.marble_y + half, tz)], radius * 0.8, material=0, sides=8)
            builder.tube([(x, frame.marble_y + half, z), (x, frame.wall_y, z)], radius * 0.75, material=0, sides=8)
            wall_ball(builder, frame, x, z, radius, material=0)
    return {'root': builder.to_mesh('MM rail', [frame.metal(themes.chrome_material())]), 'parts': []}


def bowl_spec(frame, piece):
    """Bowl: the curved wire the marble lands in and settles in (`paths[0]`), a wire cradle like the reference short's
    catcher: two wires under the marble's path, one on each side of the marble's plane and moved toward the marble so
    it rests on both where it touches the capsule, tied across underneath every 2.5 cm and held by posts that end in a
    ball at the wall (`wire_cradle`). Chrome draws clear chrome wires; Wood, Pegboard's, the Silver Rail's satin silver
    wires on birch posts. Glow draws the wires as glowing tube edges on dark posts. Color: By Note never applies: a Bowl
    plays no note."""
    wires = [wire for wire in frame.local_wires() if len(wire) >= 2]
    physics_radius = frame.params.get('radius', 0.0025)
    k = frame.marble_radius / 0.008
    builder = MeshBuilder()
    if not wires:
        builder.box((0.02, 0.01, 0.004), (0.0, frame.marble_y, 0.0))
        return {'root': builder.to_mesh('MM bowl', [themes.chrome_material()]), 'parts': []}
    if frame.style == 'glow':
        # Brighter than a rail's trim: the Bowl is the film's last image
        materials = [themes.neon_trim_material(neon_colors(frame)[1], 2.4), themes.neon_mount_material()]
    elif frame.style == 'chrome':
        materials = [frame.metal(themes.chrome_material()), themes.chrome_material()]
    else:
        materials = [frame.metal(themes.satin_silver_material()), themes.wood_material()]
    radius = min(physics_radius, CRADLE_WIRE * k)
    gap = 1.25 * frame.marble_radius
    reach = frame.marble_radius + radius
    half = min(gap / 2, reach * 0.95)
    setback = frame.marble_radius + physics_radius - math.sqrt(reach * reach - half * half)
    for wire in wires:
        # The wire turns toward the marble
        side = marble_side(wire, wire[0])
        under = offset_wire(wire, setback * side)
        # Ties run one wire radius under the wire centers, clear of the marble rolling between the wires
        ties = offset_wire(wire, (setback - radius) * side)
        wire_cradle(builder, frame, under, ties, half, radius, k)
    return {'root': builder.to_mesh('MM bowl', materials), 'parts': []}


def marble_side(wire, center):
    """+1 when the marble rides on the left of the wire's direction, -1 on the right.

    A bent wire turns toward the marble: it rolls inside the bend, above the leg and inside the wall. A straight
    wire, such as the exit stop, faces the middle of the rail."""
    turn = 0.0
    for (ax, az), (bx, bz), (cx, cz) in zip(wire, wire[1:], wire[2:]):
        turn += (bx - ax) * (cz - bz) - (bz - az) * (cx - bx)
    if abs(turn) > 1e-9:
        return 1.0 if turn > 0 else -1.0
    (ax, az), (bx, bz) = wire[0], wire[-1]
    left = (-(bz - az), bx - ax)
    return 1.0 if (center[0] - (ax + bx) / 2) * left[0] + (center[1] - (az + bz) / 2) * left[1] >= 0 else -1.0


def offset_wire(wire, distance):
    """Polyline moved `distance` to the left of its direction, keeping that distance through corners and bends"""
    result = []
    for index, (x, z) in enumerate(wire):
        normals = []
        for a, b in ((index - 1, index), (index, index + 1)):
            if a < 0 or b >= len(wire):
                continue
            (ax, az), (bx, bz) = wire[a], wire[b]
            length = math.hypot(bx - ax, bz - az)
            if length > 1e-9:
                normals.append((-(bz - az) / length, (bx - ax) / length))
        if not normals:
            result.append((x, z))
            continue
        nx, nz = sum(n[0] for n in normals), sum(n[1] for n in normals)
        size = math.hypot(nx, nz) or 1.0
        nx, nz = nx / size, nz / size
        # Scale by 1 / cos(half the turn) so the offset line stays parallel to both segments at a corner
        cos_half = max(0.2, nx * normals[0][0] + nz * normals[0][1])
        result.append((x + nx * distance / cos_half, z + nz * distance / cos_half))
    return result


def wire_post_indices(wire):
    """Ends of a wire, plus the middle of its bend where the wire turns, so posts carry the wall, bend and leg"""
    indices = [0, len(wire) - 1]
    turning = []
    for index in range(1, len(wire) - 1):
        (ax, az), (bx, bz), (cx, cz) = wire[index - 1], wire[index], wire[index + 1]
        first, second = math.atan2(bz - az, bx - ax), math.atan2(cz - bz, cx - bx)
        if abs(math.remainder(second - first, 2 * math.pi)) > 1e-3:
            turning.append(index)
    if turning:
        indices.insert(1, turning[len(turning) // 2])
    return indices


def subdivided(line, spacing=0.02):
    """The line with points at most `spacing` apart, so a long straight run with only two points still gets its posts"""
    points = list(line[:1])
    for start, end in zip(line, line[1:]):
        count = max(1, math.ceil(math.dist(start, end) / spacing))
        points.extend((start[0] + (end[0] - start[0]) * step / count, start[1] + (end[1] - start[1]) * step / count) for step in range(1, count + 1))
    return points


def post_indices(line, spacing=0.08):
    if not line:
        return []
    indices, traveled, last = [0], 0.0, 0.0
    for index in range(1, len(line)):
        traveled += math.dist(line[index - 1], line[index])
        if traveled - last >= spacing and index < len(line) - 1:
            indices.append(index)
            last = traveled
    if len(line) - 1 not in indices:
        indices.append(len(line) - 1)
    return indices


def tunnel_spec(frame, piece):
    params = frame.params
    support = params.get('radius', 0.002)
    bore = params.get('bore', 0.004)
    radius = frame.marble_radius + bore + support
    if frame.style == 'frosted':
        materials = [frame.metal(themes.frosted_material()), themes.chrome_material()]
    elif frame.style == 'glow':
        # A glossy tinted tube with glowing rings at its mouths
        body, trim = neon_colors(frame)
        materials = [themes.neon_body_material(body), themes.neon_trim_material(trim)]
    else:
        materials = [frame.toy(), themes.wood_material()]
    builder = MeshBuilder()
    if len(frame.path) >= 2:
        line = frame.offset_path(frame.marble_radius + support)
        points = [(x, frame.marble_y, z) for x, z in line]
        builder.tube(points, radius, material=0, sides=24, cap=False)
        for end, inner in ((0, 1), (-1, -2)):
            start, toward = Vector(points[end]), Vector(points[inner])
            direction = (toward - start).normalized()
            builder.tube([start - direction * 0.001, start + direction * 0.006], radius * 1.12, material=1, sides=24, cap=False)
        # The tube runs at the marble's depth, held by posts back to the wall
        for index in post_indices(line):
            x, z = line[index]
            builder.tube([(x, frame.marble_y + radius, z), (x, frame.wall_y, z)], 0.0013 * frame.marble_radius / 0.008, material=1, sides=8)
            wall_ball(builder, frame, x, z, 0.0016 * frame.marble_radius / 0.008)
    else:
        builder.cylinder(radius, 0.05, (0.0, frame.marble_y, 0.0), axis='X')
    return {'root': builder.to_mesh('MM tunnel', materials), 'parts': []}


def windmill_spec(frame, piece):
    params = frame.params
    count = max(2, round(params.get('bladeCount', 4)))
    blade_length = params.get('bladeLength', 0.06)
    blade_thickness = params.get('bladeThickness', 0.006)
    hub = params.get('hubRadius', 0.008)
    if frame.style == 'gold':
        materials = [frame.metal(themes.brass_material()), themes.chrome_material()]
    elif frame.style == 'glow':
        # Material 0 is the hub and blades, 1 the axle: saturated blades on a glowing axle cap
        body, trim = neon_colors(frame)
        materials = [themes.neon_body_material(body), themes.neon_trim_material(trim)]
    else:
        materials = [frame.toy(), themes.wood_material()]
    builder = MeshBuilder()
    depth = frame.depth * 0.85
    center_y = frame.marble_y
    builder.cylinder(hub, depth * 1.05, (0.0, center_y, 0.0), axis='Y', material=0, bevel=0.0012, segments=32)
    builder.cylinder(hub * 0.45, frame.depth * 0.3, (0.0, center_y - depth * 0.6, 0.0), axis='Y', material=1, bevel=0.0005)
    builder.cylinder(hub * 0.35, frame.wall_y - center_y, (0.0, (frame.wall_y + center_y) / 2, 0.0), axis='Y', material=1)
    # Blade k points along wall angle 2πk/n from +x, matching the physics rotor
    reach = hub + blade_length / 2
    for index in range(count):
        rotated_blade(builder, reach, blade_length, blade_thickness, depth, center_y, 2 * math.pi * index / count)
    # A windmill has no moving parts of its own: its holder turns, and a strike flashes the whole skin
    reaction = piece_reaction(piece, frame.context)
    # On Hit: Flash lights it through `mm_lit` instead
    flash = reaction['flash'] if reaction['preset'] == 'theme' else 0.0
    return {'root': builder.to_mesh('MM windmill', materials), 'parts': [], 'flash': flash}


def rotated_blade(builder, reach, length, thickness, depth, center_y, angle):
    """Adds one bevelled blade turned by `angle` (counter-clockwise on the wall) around the hub"""
    before = set(builder.bm.verts)
    builder.box((length, depth, thickness), (reach, center_y, 0.0), bevel=thickness * 0.3)
    cos, sin = math.cos(angle), math.sin(angle)
    for vertex in builder.bm.verts:
        if vertex in before:
            continue
        x, z = vertex.co.x, vertex.co.z
        vertex.co.x = x * cos - z * sin
        vertex.co.z = x * sin + z * cos


def marble_mesh(marble, context):
    """A marble in its skin. The theme's default keeps a body color that stays apart from its wall and pieces
    (`themes.marble_look`): Neon's pearl marble with a glowing rim, Studio's glass core, Pegboard's gloss. Physics never
    reads any of this: the sphere has the marble's radius in every skin."""
    theme = context['theme']
    look = marble_look(marble, context)
    radius = float(marble['radius'])
    color = marble.get('color') or '#d0d4dc'
    skin = look['skin']
    if skin == 'marble:glass':
        material = skin_materials.glass_marble_material(skin_materials.GLASS_SKIN if look['colorSource'] == 'skin' else color, look['variant'])
    elif skin == 'marble:glass-green':
        material = skin_materials.glass_marble_material(skin_materials.GLASS_GREEN_SKIN if look['colorSource'] == 'skin' else color, look['variant'], skin_materials.GLASS_GREEN_VANES)
    elif skin == 'marble:metal':
        material = skin_materials.metal_marble_material(color if look['colorSource'] == 'marble' else None)
    elif skin == 'marble:magic':
        material = skin_materials.magic_marble_material(skin_materials.MAGIC_SKIN if look['colorSource'] == 'skin' else color, look['glowColor'])
    elif skin == 'marble:pearl':
        material = themes.neon_marble_material('#d0d4dc' if look['colorSource'] == 'skin' else color)
    elif skin == 'marble:deep':
        material = themes.deep_glass_marble_material(color)
    elif skin == 'marble:none':
        # None wears the label color the scene builder passes
        material = themes.glossy_marble_material(color)
    else:
        tone = themes.marble_look(theme, color)
        if theme == 'neon' and tone['tone'] == 'pearl':
            material = themes.neon_marble_material(color)
        elif theme == 'studio':
            material = themes.deep_glass_marble_material(color)
        else:
            material = themes.glossy_marble_material(tone['body'])
    builder = MeshBuilder()
    builder.sphere(radius, segments=48, rings=24)
    return builder.to_mesh('MM marble', [material])
