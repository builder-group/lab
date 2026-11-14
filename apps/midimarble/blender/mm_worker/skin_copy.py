"""Make a Copy of a skin the worker draws, and Open in Blender on a skin's own file.

`copy_skin` writes the skin a body wears now as an asset (`assets.py`'s layout): its objects in one `MM_ASSET`
collection, in the asset frame (origin on the contact face, +Z away from it; a marble's at its center), without what the
app adds per body (reaction drivers, Trigger copies, visibility keys, the root's offset). The part that reacts is named
`MM_REACT_<part>` with its `mm_reaction`, so the copy keeps its On Hit. The app then adds it to the project with a
manifest whose `fittedParams` are this body's, so a body of the same size wears it as it is.

`open_file` opens a `.blend` in the package in a Blender window of its own, as Blender's Asset Browser opens an asset's
file; saving there is the way back.
"""
import subprocess

import bpy
from mathutils import Matrix

from .util import MANAGED_COLLECTION, OWNER, WorkerError, descendants, find_collection, resolve_package_path

ASSET_COLLECTION = 'MM_ASSET'
LAYOUTS = ('box', 'sphere')


def copy_skin(project_dir, args):
    """Writes the skin of the holder `id` to the package-relative `path`; `layout` is `box` or `sphere`, `thickness` the
    box's, `reaction` the On Hit the copy keeps (`press`, `wobble`, `glow` or `none`)"""
    layout = args.get('layout')
    if layout not in LAYOUTS:
        raise WorkerError('INVALID_ARGS', "Make a Copy works on skins of platforms, blocks and marbles; this one bends along its piece")
    target = resolve_package_path(project_dir, args.get('path'))
    holder = find_holder(args.get('id'))
    skin = next((child for child in holder.children if child.get('mm_skin')), None)
    if skin is None:
        raise WorkerError('NOT_FOUND', 'This body has no skin in Blender yet. Wait for the film to update, then try again.')
    base = Matrix.Identity(4) if layout == 'sphere' else Matrix.Translation((0.0, 0.0, -float(args.get('thickness') or 0.0) / 2))
    reaction = args.get('reaction') if args.get('reaction') in ('press', 'wobble', 'glow') else None
    taken = []
    for collection in [item for item in bpy.data.collections if item.name == ASSET_COLLECTION]:
        collection.name = ASSET_COLLECTION + ' (in use)'
        taken.append(collection)
    collection = bpy.data.collections.new(ASSET_COLLECTION)
    copies, reactions = [], []
    try:
        members = [skin, *descendants(skin)]
        for obj in members:
            if obj.type != 'MESH':
                continue
            copy = obj.copy()
            copy.data = obj.data.copy()
            copy.animation_data_clear()
            copy.data.animation_data_clear()
            for key in [key for key in copy.keys() if key.startswith('mm_')]:
                del copy[key]
            copy.parent = None
            copy.delta_location = (0.0, 0.0, 0.0)
            copy.delta_rotation_euler = (0.0, 0.0, 0.0)
            copy.delta_scale = (1.0, 1.0, 1.0)
            copy.matrix_basis = base @ local_matrix(obj, skin)
            copy.hide_render = False
            copy.hide_viewport = False
            # The part that reacts on a hit, or the skin itself when it has none
            reacts = obj.get('mm_part') is not None and obj.animation_data is not None and len(obj.animation_data.drivers) > 0
            if reaction is not None and (reacts or (obj == skin and not any(item.get('mm_part') for item in members))):
                copy.name = 'MM_REACT_' + (obj.get('mm_part') or 'Skin').title()
                copy['mm_reaction'] = reaction
                reactions.append({'part': copy.name, 'kind': reaction})
            else:
                copy.name = (obj.get('mm_part') or 'Skin').title()
            collection.objects.link(copy)
            copies.append(copy)
        if not copies:
            raise WorkerError('NOT_FOUND', 'This skin has nothing to copy.')
        target.parent.mkdir(parents=True, exist_ok=True)
        bpy.data.libraries.write(str(target), {collection}, path_remap='ABSOLUTE', compress=False)
    finally:
        for copy in copies:
            data = copy.data
            bpy.data.objects.remove(copy)
            if data is not None and data.users == 0:
                bpy.data.meshes.remove(data)
        bpy.data.collections.remove(collection)
        for item in taken:
            item.name = ASSET_COLLECTION
    return {'path': str(target), 'parts': len(copies), 'reactions': reactions}


def find_holder(mm_id):
    managed = find_collection(MANAGED_COLLECTION)
    holder = next((obj for obj in (managed.all_objects if managed else []) if obj.get('mm_id') == mm_id and obj.get('mm_owner') == OWNER and obj.get('mm_role') in ('piece', 'marble')), None)
    if holder is None:
        raise WorkerError('NOT_FOUND', 'No body %s in Blender. Wait for the film to update, then try again.' % mm_id)
    return holder


def local_matrix(obj, root):
    """Where `obj` sits under the skin root as the app built it: its own location, rotation and scale up the chain,
    without the deltas a reaction drives or the root's offset, which is the person's"""
    matrix = Matrix.Identity(4)
    current = obj
    while current is not None and current != root:
        matrix = current.matrix_parent_inverse @ Matrix.LocRotScale(current.location, current.rotation_euler, current.scale) @ matrix
        current = current.parent
    return matrix


def open_file(worker, project_dir, args):
    """Opens a package `.blend` in a Blender window of its own; the live scene stays as it is"""
    target = resolve_package_path(project_dir, args.get('path'))
    if not target.is_file() or target.suffix != '.blend':
        raise WorkerError('NOT_FOUND', 'No Blender file at ' + str(args.get('path')))
    process = subprocess.Popen([bpy.app.binary_path, str(target)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    worker.opened.append(process)
    return {'path': str(target), 'pid': process.pid}
