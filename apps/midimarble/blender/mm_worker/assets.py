"""Library skins: `assets/<id>/asset.blend` models placed on piece holders.

An asset holds one collection `MM_ASSET`. Its origin is the center of the contact surface and +Z points away from
the contact face; a marble's asset has its origin at the marble's center and scales evenly to the marble's radius. Optional reaction parts are objects named `MM_REACT_<Name>` with `mm_reaction` = `press`,
`wobble` or `glow`; under On Hit: Light Up a `glow` part lights up and stays lit as a built-in skin's part does.

Appended, not linked: the worker appends `MM_ASSET` once per asset file into a template collection that is not
in the scene (`MM asset · <path>`, kept with a fake user) and packs its images. Skins are object copies of the
template that share its meshes and materials. The scene file then carries everything it renders, so packages can
move and film jobs, which render a saved copy of the scene, need no library paths. The template is reloaded when
the file's size or modification time changes, which rebuilds the skins that use it.

A manifest may declare extra skin properties (`properties`: number or color, such as Ribbon Color). A piece's value
goes to every node input and every Value or RGB node of that name in the skin's materials; a material without one
ignores it. The skin then wears its own copy of the material, so other pieces keep theirs.

Skin layout under a piece holder:

    <holder>
      <name> skin            EMPTY, `mm_skin = 'asset'`; its local transform is the user's offset
        <name> asset frame   EMPTY, places the asset frame on the piece's contact surface and scales it
          copies of the MM_ASSET objects, hierarchy kept

Ownership follows default skins: `mm_skin_print` fingerprints the skin as the app built it (everything below the
root, so the root offset stays the user's). An edited asset skin belongs to the user and is never touched.
"""
import hashlib
import json
import math

import bpy
from mathutils import Matrix, Vector

from . import skin_materials, skins
from .util import OWNER, WorkerError, descendants, parse_color, resolve_package_path

ASSET_COLLECTION = 'MM_ASSET'
ASSET_SKIN = 'asset'
TEMPLATE_PREFIX = 'MM asset · '
REACT_PREFIX = 'MM_REACT_'
REACTION_KINDS = ('press', 'wobble', 'glow')


def layout(piece_type):
    """Contact layout of a piece type, matching the agent brief: `box`, `path`, `tube`, `rotor` or a marble's `sphere`"""
    return {'rail': 'path', 'tunnel': 'tube', 'windmill': 'rotor', 'marble': 'sphere'}.get(piece_type, 'box')


def marble_piece(marble):
    """A marble as a skin sees it: a piece with only a radius, on its holder, whose origin is the marble's center"""
    return {**marble, 'type': 'marble', 'params': {'radius': float(marble['radius'])}, 'position': {'x': 0.0, 'y': 0.0}, 'angle': 0.0}


# Templates


def load_asset(project_dir, relative, cache):
    """Template collection and manifest of a package-relative asset, loaded once per apply.

    Returns `(template, manifest, None)` or `(None, None, reason)` with reason `missingAsset` or `invalidAsset`.
    """
    if relative in cache:
        return cache[relative]
    try:
        path = resolve_package_path(project_dir, relative)
    except WorkerError:
        cache[relative] = (None, None, 'invalidAsset')
        return cache[relative]
    if not path.is_file():
        cache[relative] = (None, None, 'missingAsset')
        return cache[relative]
    stat = path.stat()
    stamp = '%d:%d' % (stat.st_mtime_ns, stat.st_size)
    name = TEMPLATE_PREFIX + relative
    template = bpy.data.collections.get(name)
    if template is None or template.get('mm_asset_stamp') != stamp:
        loaded = append_collection(path)
        if loaded is None:
            cache[relative] = (None, None, 'invalidAsset')
            return cache[relative]
        if template is not None:
            remove_template(template)
        loaded.name = name
        loaded.use_fake_user = True
        loaded['mm_asset_stamp'] = stamp
        loaded['mm_asset_path'] = relative
        loaded[OWNER] = True
        pack_images(loaded)
        template = loaded
    cache[relative] = (template, read_manifest(path.parent / 'manifest.json'), None)
    return cache[relative]


def append_collection(path):
    with bpy.data.libraries.load(str(path), link=False) as (source, target):
        if ASSET_COLLECTION not in source.collections:
            return None
        target.collections = [ASSET_COLLECTION]
    collection = target.collections[0] if target.collections else None
    if collection is None or not collection.all_objects:
        if collection is not None:
            bpy.data.collections.remove(collection)
        return None
    return collection


def remove_template(template):
    for obj in list(template.all_objects):
        bpy.data.objects.remove(obj)
    for child in list(template.children_recursive):
        bpy.data.collections.remove(child)
    bpy.data.collections.remove(template)


def pack_images(template):
    """Packs images the asset did not pack, so the scene keeps them when the package moves"""
    for obj in template.all_objects:
        for slot in obj.material_slots:
            material = slot.material
            if material is None or material.node_tree is None:
                continue
            for node in material.node_tree.nodes:
                image = getattr(node, 'image', None)
                if image is not None and image.packed_file is None and image.source == 'FILE':
                    try:
                        image.pack()
                    except RuntimeError:
                        pass


def read_manifest(path):
    try:
        value = json.loads(path.read_text())
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def stamp(template):
    return template.get('mm_asset_stamp')


# A share of light let through below this is a solid surface
SEE_THROUGH_SHARE = 0.001


def is_see_through(material):
    """Whether a material draws a see-through surface in Eevee: its Render Method is Blended, or its surface lets a fixed
    share of light through, from a Principled BSDF's Alpha below 1 or a Transparent BSDF mixed or added in by a factor
    that no texture or attribute drives. Transparency a link drives under Dithered is a cutout, such as a leaf or a
    letter, and counts as solid, as does a node group."""
    if material is None:
        return False
    if getattr(material, 'surface_render_method', None) == 'BLENDED':
        return True
    if not material.use_nodes or material.node_tree is None:
        return False
    outputs = [node for node in material.node_tree.nodes if node.type == 'OUTPUT_MATERIAL' and node.target in ('ALL', 'EEVEE')]
    output = next((node for node in outputs if node.is_active_output), outputs[0] if outputs else None)
    surface = output.inputs.get('Surface') if output is not None else None
    return surface is not None and _through(surface, 0) > SEE_THROUGH_SHARE


def _through(socket, depth):
    """The share of light the shader feeding `socket` lets through"""
    if not socket.is_linked or depth > 16:
        return 0.0
    node = socket.links[0].from_node
    if node.type == 'BSDF_TRANSPARENT':
        return 1.0
    if node.type == 'BSDF_PRINCIPLED':
        alpha = node.inputs.get('Alpha')
        return 1.0 - alpha.default_value if alpha is not None and not alpha.is_linked else 0.0
    if node.type == 'MIX_SHADER':
        factor = node.inputs[0]
        if factor.is_linked:
            return 0.0
        return (1.0 - factor.default_value) * _through(node.inputs[1], depth + 1) + factor.default_value * _through(node.inputs[2], depth + 1)
    if node.type == 'ADD_SHADER':
        return max(_through(node.inputs[0], depth + 1), _through(node.inputs[1], depth + 1))
    if node.type == 'REROUTE':
        return _through(node.inputs[0], depth + 1)
    return 0.0


# Skins


def create_asset_skin(holder, piece, template, manifest, collection, context, offset=None):
    root = bpy.data.objects.new(holder.name + ' skin', None)
    root.empty_display_type = 'PLAIN_AXES'
    root.empty_display_size = 0.01
    collection.objects.link(root)
    root.parent = holder
    root.matrix_parent_inverse.identity()
    root['mm_skin'] = ASSET_SKIN
    root['mm_owner'] = OWNER
    skins.apply_offset(root, offset)
    _populate(root, holder, piece, template, manifest, collection, context)
    return root


def refresh_asset_skin(skin, piece, template, manifest, context, collection):
    """Rebuilds an unedited asset skin whose asset, parameters or reaction changed. Returns what happened."""
    if skins.is_edited(skin):
        return 'edited'
    if skin.get('mm_skin_key') == skin_key(piece, template, manifest, context):
        return 'kept'
    for child in list(skin.children):
        skins.remove_object(child)
    _populate(skin, skin.parent, piece, template, manifest, collection, context)
    return 'rebuilt'


def skin_key(piece, template, manifest, context):
    reaction = skins.piece_reaction(piece, context)
    values = [
        'asset', template.get('mm_asset_path'), stamp(template), piece.get('type', 'platform'),
        sorted((name, round(float(value), 6)) for name, value in (piece.get('params') or {}).items()),
        sorted((manifest.get('fittedParams') or {}).items()) if isinstance(manifest.get('fittedParams'), dict) else [],
        round(float(piece.get('wallOffset', 0.0)), 6), round(context['marbleRadius'], 6), context.get('pathDepth'),
        [[round(float(point['x']), 5), round(float(point['y']), 5)] for point in (piece.get('path') or [])],
        [round(float(piece['position']['x']), 6), round(float(piece['position']['y']), 6), round(float(piece.get('angle', 0.0)), 6)]
        if layout(piece.get('type')) in ('path', 'tube') else None,
        sorted(reaction.items()),
        sorted(property_values(piece, manifest).items()),
    ]
    # Only Keep Proportions joins the key, so skins built before Fit existed stay current
    if skin_fit(piece) == 'keep':
        values.append('keep')
    # A Light Up lights the glow parts through `mm_lit` and their lit materials
    if reaction['preset'] == 'lightUp':
        values.append('lit')
    return hashlib.sha1(json.dumps(values).encode()).hexdigest()[:16]


def fingerprint(skin):
    """What the app built below the skin root; the root's own transform is the user's offset"""
    entries = []
    for obj in sorted(descendants(skin), key=lambda item: (item.get('mm_asset_part') or '', item.name)):
        data = obj.data
        entries.append([
            obj.get('mm_asset_part', 'frame' if obj.get('mm_asset_frame') else obj.name),
            obj.type,
            data.name if data is not None else None,
            len(data.vertices) if obj.type == 'MESH' else 0,
            len(data.polygons) if obj.type == 'MESH' else 0,
            [slot.material.name if slot.material else None for slot in obj.material_slots],
            [modifier.type for modifier in obj.modifiers],
            len(obj.children),
            [round(value, 5) for row in obj.matrix_basis for value in row],
        ])
    return hashlib.sha1(json.dumps(entries).encode()).hexdigest()[:16]


def _populate(root, holder, piece, template, manifest, collection, context):
    frame = skins.PieceFrame(piece, context)
    kind = layout(piece.get('type'))
    frame_object = bpy.data.objects.new(root.name.replace(' skin', '') + ' asset frame', None)
    frame_object.empty_display_type = 'ARROWS'
    frame_object.empty_display_size = 0.01
    collection.objects.link(frame_object)
    frame_object.parent = root
    frame_object.matrix_parent_inverse.identity()
    frame_object['mm_asset_frame'] = True
    frame_object['mm_owner'] = OWNER

    originals = sorted(template.all_objects, key=lambda obj: obj.name)
    asset_matrix = contact_matrix(frame, kind, manifest, built_depth(originals), skin_fit(piece))
    curve = None
    if kind in ('path', 'tube') and len(frame.path) >= 2:
        curve = path_curve(root, frame, kind, collection)
        start = min((corner[0] for obj in originals if obj.type == 'MESH' for corner in world_corners(obj)), default=0.0)
        asset_matrix = curve.matrix_basis @ Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Translation((-start, 0.0, 0.0)) @ fit_scale(frame, kind, manifest)
    frame_object.matrix_basis = asset_matrix

    copies = {}
    for original in originals:
        copy = original.copy()
        collection.objects.link(copy)
        copy['mm_owner'] = OWNER
        copy['mm_asset_part'] = original.name
        copies[original] = copy
    for original, copy in copies.items():
        if original.parent in copies:
            copy.parent = copies[original.parent]
            copy.matrix_parent_inverse = original.matrix_parent_inverse.copy()
            copy.matrix_basis = original.matrix_basis.copy()
        else:
            copy.parent = frame_object
            copy.matrix_parent_inverse.identity()
            copy.matrix_basis = asset_space(original)
        if curve is not None and copy.type == 'MESH' and original.parent not in copies:
            bend_along(copy, curve)
    reaction = skins.piece_reaction(piece, context)
    lit = skins.lit_of(piece, context, reaction) if reaction['preset'] == 'lightUp' else None
    for original, copy in copies.items():
        reaction_kind = original.get('mm_reaction')
        if original.name.startswith(REACT_PREFIX) and reaction_kind in REACTION_KINDS:
            add_part_reaction(copy, original, holder, reaction_kind, reaction, kind, lit)
    apply_properties(copies.values(), property_values(piece, manifest), context.setdefault('propertyMaterials', {}))
    if kind == 'sphere':
        # A marble hides inside a tunnel, whatever it wears
        for copy in copies.values():
            skins.add_visibility(copy, holder)
    root['mm_asset'] = template.get('mm_asset_path')
    root['mm_skin_key'] = skin_key(piece, template, manifest, context)
    root['mm_skin_print'] = fingerprint(root)


def built_depth(originals):
    """How deep an asset is built, measured from its meshes: None without any"""
    ys = [corner[1] for obj in originals if obj.type == 'MESH' for corner in world_corners(obj)]
    return max(ys) - min(ys) if ys else None


def contact_matrix(frame, kind, manifest, built_depth=None, fit=None):
    """Asset frame in the holder's local frame: x along the piece, y into the wall, z up from the contact face"""
    scale = fit_scale(frame, kind, manifest, built_depth, fit)
    if kind == 'sphere':
        return scale
    if kind == 'rotor':
        # Origin at the hub with +Z toward the camera; blade angle 0 along +x like the physics rotor
        return Matrix.Translation((0.0, frame.marble_y, 0.0)) @ Matrix.Rotation(math.pi / 2, 4, 'X') @ scale
    if kind in ('path', 'tube'):
        return scale
    thickness = frame.params.get('thickness', 0.008)
    return Matrix.Translation((0.0, 0.0, thickness / 2)) @ scale


def fit_scale(frame, kind, manifest, built_depth=None, fit=None):
    """Scales the asset from the parameters it was built for (`fittedParams`) to the piece's own. A skin follows the
    piece however large; only its contact surface has to match the Hitbox.

    Fit `keep` (Keep Proportions) scales a box evenly, by the smallest of its three ratios, so the asset keeps its shape
    and stays centered on the contact face; `stretch`, or none, fills the piece on every axis."""
    fitted = manifest.get('fittedParams') if isinstance(manifest.get('fittedParams'), dict) else {}

    def ratio(name):
        built, wanted = fitted.get(name), frame.params.get(name)
        if not isinstance(built, (int, float)) or isinstance(built, bool) or built <= 0 or wanted is None or wanted <= 0:
            return 1.0
        return wanted / built

    if kind == 'sphere':
        uniform = ratio('radius')
        return Matrix.Diagonal((uniform, uniform, uniform, 1.0))
    if kind == 'rotor':
        uniform = ratio('bladeLength')
        return Matrix.Diagonal((uniform, uniform, uniform, 1.0))
    if kind in ('path', 'tube'):
        across = ratio('radius')
        return Matrix.Diagonal((1.0, across, across, 1.0))
    depth = ratio('depth')
    # Without a fitted depth the asset's measured depth stands for it, so it fills the piece from its origin at mid depth
    if 'depth' not in fitted and built_depth is not None and built_depth > 1e-6:
        depth = frame.depth / built_depth
    if fit == 'keep':
        uniform = min(ratio('length'), depth, ratio('thickness'))
        return Matrix.Diagonal((uniform, uniform, uniform, 1.0))
    return Matrix.Diagonal((ratio('length'), depth, ratio('thickness'), 1.0))


def skin_fit(piece):
    """A piece's Fit: `keep` or `stretch`"""
    return 'keep' if (piece.get('skin') or {}).get('fit') == 'keep' else 'stretch'


def world_corners(obj):
    matrix = asset_space(obj)
    return [matrix @ Vector(corner) for corner in obj.bound_box]


def asset_space(obj):
    """Transform of a template object in the asset frame. Template objects are not in a scene, so their
    `matrix_world` may never have been evaluated; this follows the parent chain instead."""
    if obj.parent is None:
        return obj.matrix_basis.copy()
    return asset_space(obj.parent) @ obj.matrix_parent_inverse @ obj.matrix_basis


# Rails and tunnels


def path_curve(root, frame, kind, collection):
    """Poly curve along the line the asset's z = 0 follows: the top of the rail wire or the tunnel floor.

    The curve's local XY plane is the wall plane (x right, y up) and its +Z points toward the camera, so a mesh
    with x along the section, y toward the camera and z up bends in the wall plane.
    """
    support = frame.params.get('radius', 0.0025 if kind == 'path' else 0.002)
    line = frame.offset_path(support)
    first = line[0]
    data = bpy.data.curves.new(root.name + ' path', 'CURVE')
    data.dimensions = '2D'
    data.twist_mode = 'MINIMUM'
    spline = data.splines.new('POLY')
    spline.points.add(len(line) - 1)
    for point, (x, z) in zip(spline.points, line):
        point.co = (x - first[0], z - first[1], 0.0, 1.0)
    curve = bpy.data.objects.new(root.name + ' path', data)
    collection.objects.link(curve)
    curve.parent = root
    curve.matrix_parent_inverse.identity()
    curve.matrix_basis = Matrix.Translation((first[0], frame.marble_y, first[1])) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    curve.hide_render = True
    curve['mm_owner'] = OWNER
    curve['mm_asset_part'] = 'MM path'
    return curve


def bend_along(obj, curve):
    """Repeats a straight section along the curve and bends it into the curve's shape"""
    array = obj.modifiers.new('MM repeat', 'ARRAY')
    array.fit_type = 'FIT_CURVE'
    array.curve = curve
    array.use_merge_vertices = True
    bend = obj.modifiers.new('MM bend', 'CURVE')
    bend.object = curve
    bend.deform_axis = 'POS_X'


# Extra properties


def property_values(piece, manifest):
    """The piece's values of the properties its manifest declares, with the manifest's defaults under them"""
    declared = manifest.get('properties') if isinstance(manifest.get('properties'), list) else []
    chosen = ((piece.get('skin') or {}).get('properties') or {})
    values = {}
    for item in declared:
        if not isinstance(item, dict) or not isinstance(item.get('name'), str):
            continue
        value = chosen.get(item['name'], item.get('default'))
        if value is not None:
            values[item['name']] = value
    return values


def apply_properties(objects, values, shared=None):
    """Writes the values into named material inputs, on copies of the materials that have one. Bodies with the same
    values share one copy (`shared`, kept for one apply), so a shared mesh never takes an edit meant for another body."""
    if not values:
        return
    shared = {} if shared is None else shared
    for obj in objects:
        for slot in obj.material_slots:
            material = slot.material
            if material is None or material.node_tree is None or not any(_named_sockets(material, name) for name in values):
                continue
            key = (material.name, json.dumps(sorted(values.items())))
            copy = shared.get(key)
            if copy is None:
                copy = material.copy()
                for name, value in values.items():
                    for socket in _named_sockets(copy, name):
                        _set_socket(socket, value)
                shared[key] = copy
            slot.link = 'OBJECT'
            slot.material = copy


def _named_sockets(material, name):
    sockets = []
    for node in material.node_tree.nodes:
        if node.type in ('VALUE', 'RGB') and name in (node.label, node.name):
            sockets.append(node.outputs[0])
        sockets += [socket for socket in node.inputs if socket.name == name and not socket.is_linked and hasattr(socket, 'default_value')]
    return sockets


def _set_socket(socket, value):
    current = socket.default_value
    if isinstance(value, str):
        if hasattr(current, '__len__') and len(current) == 4:
            socket.default_value = parse_color(value)
    elif isinstance(value, (int, float)) and not isinstance(value, bool) and not hasattr(current, '__len__'):
        socket.default_value = float(value)


# Reactions


def add_part_reaction(part, original, holder, kind, reaction, piece_layout, lit=None):
    """Drives an `MM_REACT_*` part on each hit of its holder through its delta transforms.

    Design preset `none` turns every part off. A preset's params apply to parts of its kind; other parts use the
    default amounts. Under a Light Up (`lit`, from `skins.lit_of`) a `glow` part lights up as a built-in skin's part
    does: `skins.add_lit` drives its `mm_lit` with the Glow, Fade In and Until, and it wears its materials'
    `skin_materials.lit_ready` copies, linked to the object so the asset's other copies keep theirs.
    """
    if reaction['preset'] == 'none':
        return
    part['mm_react'] = kind
    if kind == 'press':
        amount = reaction['press'] if reaction['preset'] == 'press' else skins.DEFAULT_PRESS
        # Press along the asset's -Z, expressed in the part's parent space
        direction = asset_axis_in_parent(original, Vector((0.0, 0.0, -1.0)))
        for index in range(3):
            if abs(direction[index]) > 1e-6:
                skins.drive(part, 'delta_location', index, holder, skins.decay('%.7f' % (amount * direction[index])))
    elif kind == 'wobble':
        degrees = reaction['wobble'] if reaction['preset'] == 'wobble' else skins.DEFAULT_WOBBLE_DEGREES
        frequency = reaction['frequency'] if reaction['preset'] == 'wobble' else skins.DEFAULT_WOBBLE_HZ
        # Wobble around the axis toward the camera, so it reads in the wall plane
        axis = asset_axis_in_parent(original, Vector((0.0, 0.0, 1.0) if piece_layout == 'rotor' else (0.0, -1.0, 0.0)))
        index = max(range(3), key=lambda item: abs(axis[item]))
        expression = skins.wobble_expression(degrees * math.copysign(1.0, axis[index]), frequency)
        skins.drive(part, 'delta_rotation_euler', index, holder, expression)
    elif kind == 'glow' and lit is not None:
        skins.add_lit(part, holder, lit)
        for slot in part.material_slots:
            if slot.material is not None:
                lit_material = skin_materials.lit_ready(slot.material)
                slot.link = 'OBJECT'
                slot.material = lit_material
    elif kind == 'glow':
        strength = reaction['flash'] if reaction['preset'] == 'glow' else skins.DEFAULT_GLOW
        part['mm_flash'] = 0.0
        skins.drive(part, '["mm_flash"]', -1, holder, skins.decay('%.4f' % strength))
        for slot in part.material_slots:
            if slot.material is not None:
                hook_flash(slot.material)


def asset_axis_in_parent(original, axis):
    """`axis` of the asset frame expressed in the space of the object's parent within the asset"""
    if original.parent is None:
        return axis
    rotation = (asset_space(original.parent) @ original.matrix_parent_inverse).to_3x3()
    local = rotation.inverted_safe() @ axis
    return local.normalized() if local.length > 1e-9 else axis


def hook_flash(material):
    """Adds the object property `mm_flash` to the material's emission strength, once.

    Objects without the property read 0, so other objects sharing the material do not glow.
    """
    if material.get('mm_flash_hook') or material.node_tree is None:
        return
    tree = material.node_tree
    principled = next((node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED'), None)
    if principled is None:
        return
    strength = principled.inputs.get('Emission Strength')
    color = principled.inputs.get('Emission Color')
    if strength is None or strength.is_linked:
        return
    attribute = tree.nodes.new('ShaderNodeAttribute')
    attribute.attribute_type = 'OBJECT'
    attribute.attribute_name = 'mm_flash'
    add = tree.nodes.new('ShaderNodeMath')
    add.operation = 'ADD'
    add.inputs[1].default_value = strength.default_value
    tree.links.new(attribute.outputs['Fac'], add.inputs[0])
    tree.links.new(add.outputs['Value'], strength)
    base = principled.inputs.get('Base Color')
    if color is not None and not color.is_linked and max(color.default_value[:3]) < 1e-4 and base is not None and not base.is_linked:
        color.default_value = base.default_value
    material['mm_flash_hook'] = True
