"""Where the app's objects sit in Blender's Outliner: the film as the app's Layers shows it (`studio/outline.ts`).

    MidiMarble
      Track      pieces; a Group's or Pattern's in a collection of its name
      Marbles    marbles, Decor that moves with one, and Struck Notes
      Decor      Decor on the wall; an Array's, a Scatter's or a Group's in a collection of its name
      Text       Text on the wall
      Camera     the film camera with what hangs from it: the pool of light, Particles, Decor that moves with it
      Studio     the wall and the lights
    Made by Agent           what `agent/scene.py` made (`agent_script.py`)
    Removed in MidiMarble   Blender work whose layer the app removed, hidden

Each object keeps its tree: a holder's skin, a Decor item's parts and Decor that moves with a piece are its children,
so they sit in its collection, one level under it, as in Layers. A marble rolls, so Decor that moves with one copies
its location instead of being its child, and sits beside it in Marbles. Code finds the app's objects by their tags
anywhere under MidiMarble (`all_objects`) and makes new ones in MidiMarble itself; `arrange` then moves what the app
tagged to its layer after each apply. What a person adds stays where they put it and stays theirs, in a layer's
collection too (Made in Blender, `decor.py`). Moving an object between collections keeps the object, so drivers,
Triggers and node trees that point at it keep working.
"""
import bpy

from .decor import FOLLOW_CONSTRAINT
from .util import (
    CAMERA_COLLECTION,
    DECOR_COLLECTION,
    GROUP_PROPERTY,
    LAYER_COLLECTIONS,
    MANAGED_COLLECTION,
    MARBLES_COLLECTION,
    OWNER,
    STUDIO_COLLECTION,
    TEXT_COLLECTION,
    TRACK_COLLECTION,
    ensure_collection,
    is_layer_collection,
)

GROUP_NAME_PROPERTY = 'mm_group_name'
LAYER_OF_ROLE = {
    'piece': TRACK_COLLECTION,
    'marble': MARBLES_COLLECTION,
    'events': MARBLES_COLLECTION,
    'decor': DECOR_COLLECTION,
    'text': TEXT_COLLECTION,
    'studio.camera': CAMERA_COLLECTION,
}


def arrange(groups):
    """Moves each object the app tagged under MidiMarble to its layer, a piece or Decor item in a Group to the Group's
    collection; a Group's collection the project no longer has goes once nothing is in it. Returns how many moved."""
    root = ensure_collection(MANAGED_COLLECTION)
    layers = {name: ensure_collection(name) for name in LAYER_COLLECTIONS}
    by_member = {member: group for group in groups or [] for member in group.get('members') or []}
    group_collections = {collection[GROUP_PROPERTY]: collection for collection in root.children_recursive if collection.get(GROUP_PROPERTY) is not None}
    # Where each object is, read once: `users_collection` per object scans every collection
    where = {}
    for collection in (root, *root.children_recursive):
        if is_layer_collection(collection):
            for obj in collection.objects:
                where.setdefault(obj, []).append(collection)
    used = set()

    def group_collection(group, layer):
        collection = group_collections.get(group['id'])
        if collection is None:
            collection = bpy.data.collections.new(group['name'])
            collection[GROUP_PROPERTY] = group['id']
            collection[OWNER] = True
            group_collections[group['id']] = collection
        elif collection.get(GROUP_NAME_PROPERTY) != group['name']:
            collection.name = group['name']
        collection[GROUP_NAME_PROPERTY] = group['name']
        if collection.name not in layer.children:
            for parent in (root, *root.children_recursive):
                if collection.name in parent.children:
                    parent.children.unlink(collection)
            layer.children.link(collection)
        used.add(group['id'])
        return collection

    def home_of(obj):
        top = obj
        while top.parent is not None and top.parent.get('mm_owner') == OWNER:
            top = top.parent
        follow = top.constraints.get(FOLLOW_CONSTRAINT)
        if follow is not None and follow.target is not None and follow.target.get('mm_owner') == OWNER:
            return home_of(follow.target)
        role = top.get('mm_role') or ''
        layer = layers.get(LAYER_OF_ROLE.get(role) or (STUDIO_COLLECTION if role.startswith('studio.') else ''))
        group = by_member.get(top.get('mm_id')) if role in ('piece', 'decor') else None
        return group_collection(group, layer) if group is not None else layer

    moved = 0
    for obj, current in where.items():
        if obj.get('mm_owner') != OWNER:
            continue
        home = home_of(obj)
        if home is None or current == [home]:
            continue
        if home not in current:
            home.objects.link(obj)
        for collection in current:
            if collection != home:
                collection.objects.unlink(obj)
        moved += 1
    for group_id, collection in group_collections.items():
        if group_id not in used and not collection.objects and not collection.children:
            bpy.data.collections.remove(collection)
    return moved
