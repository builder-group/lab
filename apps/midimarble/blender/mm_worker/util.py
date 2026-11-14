"""Shared helpers: errors, atomic files, package paths, colors and collections."""
import json
import math
import os
from pathlib import Path

import bpy

# The Outliner shows the film as the app's Layers do (`studio/outline.ts`): everything the app builds sits in one
# collection, MidiMarble, a collection per layer in it, and Groups and Patterns one level further (`outliner.py`)
MANAGED_COLLECTION = 'MidiMarble'
TRACK_COLLECTION = 'Track'
MARBLES_COLLECTION = 'Marbles'
DECOR_COLLECTION = 'Decor'
TEXT_COLLECTION = 'Text'
CAMERA_COLLECTION = 'Camera'
STUDIO_COLLECTION = 'Studio'
LAYER_COLLECTIONS = (TRACK_COLLECTION, MARBLES_COLLECTION, DECOR_COLLECTION, TEXT_COLLECTION, CAMERA_COLLECTION, STUDIO_COLLECTION)
# Beside it: Blender work whose layer the app removed, kept for the person and never drawn
DETACHED_COLLECTION = 'Removed in MidiMarble'
# Which of the app's collections one is, so a person may rename it
COLLECTION_PROPERTY = 'mm_collection'
# The Group or Pattern a collection in Track or Decor holds, by its ID
GROUP_PROPERTY = 'mm_group'
# Blender's color tags mark the app's collections in the Outliner
APP_COLOR = 'COLOR_05'
DETACHED_COLOR = 'COLOR_01'
OWNER = 'midimarble'
# Space between a marble and the wall so its skin never intersects the wall plane
MARBLE_WALL_GAP = 0.0005


def path_depth(marble):
    """How far out from the wall a marble's path runs, a look only: `pathDepth` in pieces.ts, right at the wall when absent"""
    return float(marble.get('pathDepth', float(marble['radius']) + MARBLE_WALL_GAP))
DEFAULT_PIECE_DEPTH = 0.02
DEFAULT_MARBLE_RADIUS = 0.008


class WorkerError(Exception):
    """An expected failure reported to the host as `{code, message}`"""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def write_json_atomic(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    # The temporary name does not end in `.json`, so mailbox readers never pick up a partial file
    temporary = path.with_name(path.name + '.tmp-' + str(os.getpid()))
    temporary.write_text(json.dumps(value, allow_nan=False))
    temporary.replace(path)


def resolve_package_path(project_dir, relative):
    """Resolves a package-relative path and rejects paths that leave the package"""
    if not isinstance(relative, str) or not relative:
        raise WorkerError('INVALID_ARGS', 'Expected a package-relative path')
    root = Path(project_dir).resolve()
    candidate = Path(relative)
    resolved = (candidate if candidate.is_absolute() else root / candidate).resolve()
    if resolved != root and root not in resolved.parents:
        raise WorkerError('INVALID_ARGS', 'Path leaves the package: ' + relative)
    return resolved


def srgb_to_linear(channel):
    if channel <= 0.04045:
        return channel / 12.92
    return ((channel + 0.055) / 1.055) ** 2.4


def parse_color(value, fallback=(0.8, 0.8, 0.8)):
    """Parses `#rrggbb` into a linear RGBA tuple for Blender material and object colors"""
    if isinstance(value, str) and len(value) == 7 and value.startswith('#'):
        try:
            srgb = [int(value[index:index + 2], 16) / 255 for index in (1, 3, 5)]
            return (*[srgb_to_linear(channel) for channel in srgb], 1.0)
        except ValueError:
            pass
    return (*fallback, 1.0)


def ensure_collection(name):
    """The app's collection `name`: MidiMarble, one of its layers, or one beside it. Asking for any of MidiMarble's makes
    them all, in the order Layers lists them, so the Outliner always reads the same."""
    scene = bpy.context.scene
    if name != MANAGED_COLLECTION and name not in LAYER_COLLECTIONS:
        return _app_collection(name, scene.collection)
    root = _app_collection(MANAGED_COLLECTION, scene.collection)
    layers = {layer: _app_collection(layer, root) for layer in LAYER_COLLECTIONS}
    return layers.get(name, root)


def find_collection(name):
    """The app's collection `name` when the file has it, whatever a person renamed it to"""
    return next((collection for collection in bpy.data.collections if collection.get(COLLECTION_PROPERTY) == name), None)


def is_layer_collection(collection):
    """MidiMarble, a layer or a Group's collection in one: what a person adds there is still theirs"""
    return collection.get(GROUP_PROPERTY) is not None or collection.get(COLLECTION_PROPERTY) in (MANAGED_COLLECTION, *LAYER_COLLECTIONS)


def _app_collection(name, parent):
    collection = find_collection(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
        collection[COLLECTION_PROPERTY] = name
        collection[OWNER] = True
        collection.color_tag = DETACHED_COLOR if name == DETACHED_COLLECTION else APP_COLOR
    if collection.name not in parent.children:
        parent.children.link(collection)
    return collection


def ensure_detached_collection():
    """Blender work whose layer or piece is gone: kept for the person to recover, never drawn in a film"""
    collection = ensure_collection(DETACHED_COLLECTION)
    collection.hide_render = True
    collection.hide_viewport = True
    return collection


def link_only_to(obj, collection, remove_from=None):
    """Links `obj` to `collection`, unlinking it from `remove_from` and the collections in it when given"""
    if obj.name not in collection.objects:
        collection.objects.link(obj)
    if remove_from is None:
        return
    for other in (remove_from, *remove_from.children_recursive):
        if other != collection and obj.name in other.objects:
            other.objects.unlink(obj)


def descendants(obj):
    """Every object under `obj`, depth first in `children` order. Reading `children` scans every object in the file,
    so the tree is read in one pass: per child it took 1.5 s of a re-apply in a scene of 4,600 objects."""
    children = {}
    for other in bpy.data.objects:
        if other.parent is not None:
            children.setdefault(other.parent, []).append(other)
    result = []
    stack = list(reversed(children.get(obj, [])))
    while stack:
        child = stack.pop()
        result.append(child)
        stack.extend(reversed(children.get(child, [])))
    return result


def tag(obj, mm_id, role):
    obj['mm_id'] = mm_id
    obj['mm_role'] = role
    obj['mm_owner'] = OWNER


def finite(value, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise WorkerError('INVALID_DESCRIPTION', 'Expected a finite number for ' + name)
    return float(value)
