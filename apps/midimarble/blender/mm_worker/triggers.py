"""Triggers: the film's timing as keyed custom properties, written from the keys the app computes (`triggers.ts`).

Every sync rewrites them in place, on objects that stay the same, so a person's or an agent's drivers keep working:

- each piece and marble holder: `Hit · pulse`, `Hit · since`, `Hit · until`, `Hit · count`, and `Hit · velocity` and
  `Hit · pitch` where its hits have them. A copy of each sits on the objects of its skin, driven from the holder, so a
  skin's own material reads it with an Attribute node of type Object.
- the Scene: each Marker's `Marker · <name> · pulse`, `since`, `until`, `on` and `progress`, and while a song has a
  tempo `Bar · pulse`, `since`, `until`, `count` and `progress`. Any material reads them with an Attribute node of type
  View Layer, and a driver with a Single Property of the Scene.
- a Blender timeline marker per Marker, on its frame
- Struck Notes, in Marbles: a mesh with a point per struck note at the marble, attributes `time`, `pitch`, `velocity`,
  `marble` and `piece`, for Geometry Nodes effects that work from each point's age

Only simple-expression drivers read them, which Blender runs without Python; `slow_drivers` lists any that isn't.
"""
import json

import bpy
import numpy as np
from bpy_extras import anim_utils

from . import anim, skins
from .util import MANAGED_COLLECTION, OWNER, find_collection, path_depth

EVENTS_NAME = 'Struck Notes'
SCENE_ACTION = 'MM · Scene'
INTERPOLATION = {'linear': anim.INTERPOLATION_LINEAR, 'constant': anim.INTERPOLATION_CONSTANT}
TOOLTIP = 'MidiMarble Trigger, rewritten on every sync. Shape a reaction in the driver or material that reads it.'


def apply_triggers(triggers, holders, scene, managed, marbles):
    """Writes the description's `triggers` onto the written holders, their skins, the Scene and the Events object"""
    triggers = triggers or {}
    by_holder = {item['id']: item.get('channels') or [] for item in triggers.get('holders') or []}
    # `children` scans every object in the file, so the tree is read once
    children = {}
    for obj in bpy.data.objects:
        if obj.parent is not None:
            children.setdefault(obj.parent, []).append(obj)
    keys = 0
    for mm_id, holder in holders.items():
        channels = by_holder.get(mm_id, [])
        keys += write_channels(holder, channels, anim.ensure_channelbag(holder))
        copy_onto_skins(holder, [channel['name'] for channel in channels], children)
    keys += write_channels(scene, triggers.get('scene') or [], scene_channelbag(scene))
    return {
        'keys': keys,
        'markers': write_markers(scene, triggers.get('markers') or []),
        'events': write_events(managed, triggers.get('events') or [], marbles),
        'slowDrivers': slow_drivers(managed, scene),
    }


def write_channels(owner, channels, channelbag):
    """Keys each channel as the owner's custom property; the ones it had before and no longer has go"""
    names = [channel['name'] for channel in channels]
    previous = [name for name in owner.get('mm_triggers', []) if name not in names]
    paths = {path_of(name) for name in [*names, *previous]}
    for fcurve in list(channelbag.fcurves):
        if fcurve.data_path in paths:
            channelbag.fcurves.remove(fcurve)
    for name in previous:
        if name in owner:
            del owner[name]
    count = 0
    for channel in channels:
        keys = np.asarray(channel.get('keys') or [0.0, 0.0], dtype=np.float64).reshape(-1, 2)
        owner[channel['name']] = float(keys[0, 1])
        owner.id_properties_ui(channel['name']).update(description=TOOLTIP)
        anim.write_fcurve(channelbag, path_of(channel['name']), 0, keys[:, 0], keys[:, 1], INTERPOLATION.get(channel.get('interpolation'), anim.INTERPOLATION_LINEAR))
        count += len(keys)
    owner['mm_triggers'] = names
    return count


def copy_onto_skins(holder, names, children):
    """Each of the holder's channels on its skin's objects, driven from the holder, so the skin's own materials read it.
    A skin the person changed in Blender is theirs and keeps what it has."""
    def tree(obj):
        for child in children.get(obj, []):
            yield child
            yield from tree(child)

    for skin in children.get(holder, []):
        if not skin.get('mm_skin') or skins.is_edited(skin):
            continue
        for obj in [skin, *(item for item in tree(skin) if item.type == 'MESH')]:
            for name in obj.get('mm_trigger_copies', []):
                if name not in names:
                    obj.driver_remove(path_of(name))
                    if name in obj:
                        del obj[name]
            for name in names:
                obj[name] = 0.0
                driver = obj.driver_add(path_of(name)).driver
                driver.type = 'SCRIPTED'
                variable = driver.variables[0] if len(driver.variables) else driver.variables.new()
                variable.name = 'v'
                variable.type = 'SINGLE_PROP'
                variable.targets[0].id_type = 'OBJECT'
                variable.targets[0].id = holder
                variable.targets[0].data_path = path_of(name)
                driver.expression = 'v'
            obj['mm_trigger_copies'] = names


def scene_channelbag(scene):
    """The Scene's channelbag: of the person's own Scene action when there is one, where only the Triggers' paths change"""
    animation = scene.animation_data or scene.animation_data_create()
    action = animation.action
    if action is None:
        action = bpy.data.actions.get(SCENE_ACTION) or bpy.data.actions.new(SCENE_ACTION)
        action['mm_owner'] = 'midimarble'
        animation.action = action
    slot = animation.action_slot
    if slot is None:
        slot = next((item for item in action.slots if item.target_id_type == 'SCENE'), None) or action.slots.new('SCENE', scene.name)
        animation.action_slot = slot
    return anim_utils.action_ensure_channelbag_for_slot(action, slot)


def write_markers(scene, markers):
    """A timeline marker per Marker, made again each sync; markers the person added stay"""
    written = json.loads(scene.get('mm_timeline_markers', '[]'))
    for name, frame in written:
        marker = next((item for item in scene.timeline_markers if item.name == name and item.frame == frame), None)
        if marker is not None:
            scene.timeline_markers.remove(marker)
    now = []
    for marker in markers:
        frame = int(marker['frame'])
        scene.timeline_markers.new(str(marker['name']), frame=frame)
        now.append([str(marker['name']), frame])
    scene['mm_timeline_markers'] = json.dumps(now)
    return len(now)


def events_object():
    """Struck Notes, found by its tag: nodes and drivers point at the object, so it is kept, never made again"""
    managed = find_collection(MANAGED_COLLECTION)
    return next((item for item in (managed.all_objects if managed else []) if item.get('mm_role') == 'events' and item.get('mm_owner') == OWNER), None)


def write_events(managed, events, marbles):
    """Struck Notes' points, rebuilt in place: one per struck note, where its marble is at that moment"""
    obj = events_object()
    if obj is None:
        obj = bpy.data.objects.new(EVENTS_NAME, bpy.data.meshes.new(EVENTS_NAME))
        obj['mm_owner'] = OWNER
        obj['mm_role'] = 'events'
        managed.objects.link(obj)
    # Its points are data for Geometry Nodes; nothing of it renders
    obj.hide_render = True
    mesh = obj.data
    mesh.clear_geometry()
    count = len(events)
    depths = [path_depth(marble) for marble in marbles]
    marble_index = np.asarray([int(event['marble']) for event in events], dtype=np.int32)
    positions = np.zeros((count, 3), dtype=np.float32)
    for index, event in enumerate(events):
        depth = depths[event['marble']] if 0 <= event['marble'] < len(depths) else 0.0
        positions[index] = (float(event['x']), -depth, float(event['y']))
    mesh.vertices.add(count)
    mesh.vertices.foreach_set('co', positions.ravel())
    columns = {
        'time': ('FLOAT', np.asarray([float(event['time']) for event in events], dtype=np.float32)),
        'pitch': ('INT', np.asarray([int(event['pitch']) for event in events], dtype=np.int32)),
        'velocity': ('FLOAT', np.asarray([float(event['velocity']) for event in events], dtype=np.float32)),
        'marble': ('INT', marble_index),
        'piece': ('INT', np.asarray([int(event['piece']) for event in events], dtype=np.int32)),
    }
    for name, (kind, values) in columns.items():
        attribute = mesh.attributes.get(name) or mesh.attributes.new(name, kind, 'POINT')
        if count:
            attribute.data.foreach_set('value', values)
    mesh.update()
    return count


def slow_drivers(managed, scene):
    """App-made drivers Blender would run only with Python allowed, `object: path`; empty when every one is a simple
    expression, which the worker and the film render run as they are"""
    owners = [scene, *managed.all_objects]
    slow = []
    for owner in owners:
        animation = getattr(owner, 'animation_data', None)
        if animation is None:
            continue
        for fcurve in animation.drivers:
            driver = fcurve.driver
            if driver.type == 'SCRIPTED' and not driver.is_simple_expression:
                slow.append('%s: %s' % (owner.name, fcurve.data_path))
    return sorted(set(slow))


def path_of(name):
    return '["%s"]' % name
