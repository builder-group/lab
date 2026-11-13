"""The agent's Blender script: `agent/scene.py` in the package, run after every sync into its own collection.

Contract (the film-look guide says it for agents):

- The script runs with `bpy` and `mm` after each `apply_scene`, and with `run_agent_script` on `blender.runScript`.
  What it makes goes into `MidiMarble · agent`, emptied and made again on every run, so the script describes the
  result rather than changing it step by step. An object it leaves elsewhere is moved there and named in `moved`.
- It reads anything: holders, skins, the Scene's and holders' Triggers, Markers, the Events object. It changes only what
  it made. A change to an app object (anything in the managed or studio collections, or the Scene's frame range, frame
  rate, size, camera and world) fails the run: what can be put back is put back, the sync is applied again for the rest,
  and `changed` names each one.
- Every driver it makes must be a simple expression, which Blender runs without Python, so the film plays what the
  preview showed; one that isn't fails the run.
- A run that fails keeps the last good result. The report is `{ran, ok, objects, ms, error?: {file, line, message,
  traceback}, changed?, slowDrivers?, moved?}`.

A short AST check refuses what a scene script never needs and could break the package with: subprocess, sockets,
`os.system`, `eval`, `exec`, opening a file for writing, and Blender's save, open, read and quit operators. Blender has
no sandbox; this guards against mistakes, not malice (the agent already runs on the person's Mac).
"""
import ast
import json
import time
import traceback
from pathlib import Path

import bpy

from . import studio, triggers
from .util import MANAGED_COLLECTION, OWNER, STUDIO_COLLECTION

AGENT_COLLECTION = 'MidiMarble · agent'
STAGING_COLLECTION = 'MidiMarble · agent · next'
SCRIPT = 'agent/scene.py'
AGENT_TAG = 'mm_agent'
# What a run may make, removed again before the next run makes it anew
DATA_KINDS = (
    'objects', 'meshes', 'curves', 'materials', 'node_groups', 'lights', 'cameras', 'images', 'textures', 'actions',
    'collections', 'fonts', 'particles', 'grease_pencils', 'metaballs', 'lattices', 'volumes', 'pointclouds',
)
DENIED_MODULES = {'subprocess', 'socket', 'shutil', 'multiprocessing', 'urllib', 'http', 'requests', 'ctypes', 'asyncio'}
DENIED_CALLS = ('eval', 'exec', 'compile', '__import__', 'os.system', 'os.popen', 'os.remove', 'os.unlink', 'os.rmdir',
                'os.rename', 'os.replace', 'os.kill', 'os.fork', 'os.exec', 'os.spawn')
DENIED_OPERATORS = ('wm.save', 'wm.open_mainfile', 'wm.read_', 'wm.quit_blender', 'wm.revert_mainfile', 'wm.recover')
SCENE_SETTINGS = ('frame_start', 'frame_end', 'render.fps', 'render.fps_base', 'render.resolution_x', 'render.resolution_y')


def script_path(project_dir):
    return Path(project_dir) / 'agent' / 'scene.py'


def run(project_dir):
    """Runs `agent/scene.py` when the package has one; without one the agent's collection goes"""
    path = script_path(project_dir)
    if not path.is_file():
        removed = remove_tagged(set())
        collection = bpy.data.collections.get(AGENT_COLLECTION)
        if collection is not None:
            bpy.data.collections.remove(collection)
        return {'ran': False, 'removed': removed}
    began = time.perf_counter()
    source = path.read_text()
    refused = check_source(source)
    if refused is not None:
        return failed(began, refused)
    scene = bpy.context.scene
    frame = scene.frame_current
    guard = Guard(scene)
    before = data_pointers()
    staging = bpy.data.collections.new(STAGING_COLLECTION)
    scene.collection.children.link(staging)
    staging[OWNER] = True
    error = None
    try:
        namespace = {'bpy': bpy, 'mm': Api(project_dir, scene, staging), '__name__': '__agent_scene__', '__file__': str(path)}
        exec(compile(source, SCRIPT, 'exec'), namespace)
    except BaseException as exception:  # noqa: BLE001 - a script's SystemExit is its error too
        error = error_report(exception)
    if scene.frame_current != frame:
        scene.frame_set(frame)
    made = [item for item in new_data(before) if item != staging]
    moved = gather(made, staging, scene)
    changed, relink = guard.restore()
    slow = slow_drivers(made)
    report = {'ran': True, 'objects': sum(1 for item in made if isinstance(item, bpy.types.Object))}
    if moved:
        report['moved'] = moved
    if error is None and changed:
        error = {'file': SCRIPT, 'line': None, 'message': 'scene.py changed what MidiMarble owns, so the run was undone: %s. Change only what the script makes.' % '; '.join(changed[:6])}
        report['changed'] = changed
    if error is None and slow:
        error = {'file': SCRIPT, 'line': None, 'message': 'These drivers run only with Python allowed, so a film would play them still: %s. Use a simple expression: numbers, var names, + - * / **, min max abs exp sin cos sqrt floor clamp lerp smoothstep and the like.' % '; '.join(slow[:6])}
        report['slowDrivers'] = slow
    if error is not None:
        discard(made, staging)
        return {**report, **failed(began, error), 'relink': relink}
    keep(made, staging)
    return {**report, 'ok': True, 'ms': round((time.perf_counter() - began) * 1000, 1), 'relink': relink}


def failed(began, error):
    return {'ran': True, 'ok': False, 'error': error, 'ms': round((time.perf_counter() - began) * 1000, 1)}


# The script's API


class Api:
    """`mm` in the script: where to put what it makes, and the app's objects to read"""

    def __init__(self, project_dir, scene, collection):
        self.project_dir = str(project_dir)
        self.scene = scene
        # Where everything the script makes goes
        self.collection = collection
        managed = bpy.data.collections.get(MANAGED_COLLECTION)
        self._managed = list(managed.objects) if managed is not None else []

    def add(self, obj):
        """Puts an object the script made into its collection, only there, and returns it"""
        if obj.name not in self.collection.objects:
            self.collection.objects.link(obj)
        for collection in list(obj.users_collection):
            if collection != self.collection:
                collection.objects.unlink(obj)
        return obj

    def new_object(self, name, data=None):
        """A new object in the script's collection"""
        return self.add(bpy.data.objects.new(name, data))

    def holder(self, mm_id):
        """The holder of a piece or marble by its ID in get_state, which carries its Triggers; None when there is none"""
        return next((obj for obj in self._managed if obj.get('mm_id') == mm_id and obj.get('mm_role') in ('piece', 'marble')), None)

    def holders(self):
        """Every piece and marble holder by ID"""
        return {obj['mm_id']: obj for obj in self._managed if obj.get('mm_role') in ('piece', 'marble') and obj.get('mm_owner') == OWNER}

    def decor(self, mm_id):
        """A Decor item's object by its ID in get_state"""
        key = mm_id if mm_id.startswith('decor:') else 'decor:' + mm_id
        return next((obj for obj in self._managed if obj.get('mm_id') == key and obj.get('mm_role') in ('decor', 'text')), None)

    @property
    def events(self):
        """`MidiMarble · Events`: a point per struck note with `time`, `pitch`, `velocity`, `marble` and `piece`"""
        return bpy.data.objects.get(triggers.EVENTS_NAME)

    @property
    def camera(self):
        return studio.studio_object('studio.camera')

    def triggers(self, owner=None):
        """The Trigger names on a holder, or on the Scene without one"""
        owner = self.scene if owner is None else owner
        return list(owner.get('mm_triggers', []))

    def drive(self, target, path, source, trigger, expression='var', index=-1):
        """A simple-expression driver on `target.path` (an `index` for one channel of a vector) reading `source`'s
        Trigger as `var`, such as `mm.drive(ring, 'scale', holder, 'Hit · since', '1 + 0.4*exp(-var/0.08)', 0)`"""
        fcurve = target.driver_add(path, index) if index >= 0 else target.driver_add(path)
        driver = fcurve.driver
        driver.type = 'SCRIPTED'
        variable = driver.variables[0] if len(driver.variables) else driver.variables.new()
        variable.name = 'var'
        variable.type = 'SINGLE_PROP'
        variable.targets[0].id_type = 'SCENE' if isinstance(source, bpy.types.Scene) else 'OBJECT'
        variable.targets[0].id = source
        variable.targets[0].data_path = '["%s"]' % trigger
        driver.expression = expression
        return fcurve


# Source check


def check_source(source):
    """Refuses a script that can't be compiled or calls what a scene script never needs; None when it may run"""
    try:
        tree = ast.parse(source, SCRIPT)
    except SyntaxError as error:
        return {'file': SCRIPT, 'line': error.lineno, 'message': 'SyntaxError: %s' % error.msg, 'traceback': traceback.format_exception_only(type(error), error)[-1].strip()}
    for node in ast.walk(tree):
        refusal = None
        if isinstance(node, ast.Import):
            refusal = next(('import %s' % alias.name for alias in node.names if alias.name.split('.')[0] in DENIED_MODULES), None)
        elif isinstance(node, ast.ImportFrom) and (node.module or '').split('.')[0] in DENIED_MODULES:
            refusal = 'from %s import' % node.module
        elif isinstance(node, ast.Call):
            name = dotted(node.func)
            if name in DENIED_CALLS or any(name.startswith(prefix + '.') or name.startswith(prefix + '_') for prefix in DENIED_CALLS if prefix.startswith('os.')):
                refusal = name + '()'
            elif name.startswith('bpy.ops.') and any(name[len('bpy.ops.'):].startswith(operator) for operator in DENIED_OPERATORS):
                refusal = name + '()'
            elif name == 'open' and opens_for_writing(node):
                refusal = 'open() for writing'
        if refusal is not None:
            return {'file': SCRIPT, 'line': getattr(node, 'lineno', None), 'message': '%s is not allowed in scene.py. The script only makes objects; the app saves the scene, and files you write go through your own tools.' % refusal}
    return None


def dotted(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return dotted(node.value) + '.' + node.attr
    return ''


def opens_for_writing(call):
    mode = call.args[1] if len(call.args) > 1 else next((keyword.value for keyword in call.keywords if keyword.arg == 'mode'), None)
    if mode is None:
        return False
    if not isinstance(mode, ast.Constant) or not isinstance(mode.value, str):
        return True
    return any(flag in mode.value for flag in 'wax+')


def error_report(exception):
    """The script's own frame where it failed, with the traceback from there"""
    frames = [frame for frame in traceback.extract_tb(exception.__traceback__) if frame.filename == SCRIPT]
    line = frames[-1].lineno if frames else getattr(exception, 'lineno', None)
    lines = traceback.format_exception(type(exception), exception, exception.__traceback__)
    # Leave out the worker's own frames before the script's first
    start = next((index for index, text in enumerate(lines) if SCRIPT in text), 0)
    text = ''.join([lines[0], *lines[start:]]) if start else ''.join(lines)
    return {'file': SCRIPT, 'line': line, 'message': '%s: %s' % (type(exception).__name__, exception), 'traceback': text.strip()[-4000:]}


# What the run made


def data_pointers():
    return {kind: {item.as_pointer() for item in getattr(bpy.data, kind)} for kind in DATA_KINDS if hasattr(bpy.data, kind)}


def new_data(before):
    made = []
    for kind, pointers in before.items():
        made += [item for item in getattr(bpy.data, kind) if item.as_pointer() not in pointers]
    return made


def gather(made, staging, scene):
    """Moves objects the script made outside its collection into it, so every run starts clean; returns their names"""
    moved = []
    for item in made:
        if not isinstance(item, bpy.types.Object) or item.name in staging.objects:
            continue
        staging.objects.link(item)
        for collection in list(item.users_collection):
            if collection != staging:
                collection.objects.unlink(item)
        moved.append(item.name)
    # A collection the script made hangs under its own, never beside the app's
    for item in made:
        if isinstance(item, bpy.types.Collection) and item.name in scene.collection.children and item != staging:
            scene.collection.children.unlink(item)
            if item.name not in staging.children:
                staging.children.link(item)
    return moved


def slow_drivers(made):
    """Drivers on what the script made that Blender runs only with Python allowed"""
    slow = []
    for item in made:
        owners = [item]
        data = getattr(item, 'data', None)
        if data is not None:
            owners.append(data)
        node_tree = getattr(item, 'node_tree', None)
        if node_tree is not None:
            owners.append(node_tree)
        for owner in owners:
            animation = getattr(owner, 'animation_data', None)
            for fcurve in (animation.drivers if animation is not None else []):
                driver = fcurve.driver
                if driver.type == 'SCRIPTED' and not driver.is_simple_expression:
                    slow.append('%s %s: %s' % (item.name, fcurve.data_path, driver.expression))
    return sorted(set(slow))


def discard(made, staging):
    for item in made:
        if isinstance(item, bpy.types.Object):
            bpy.data.objects.remove(item)
    for item in made:
        remove_datablock(item)
    bpy.data.collections.remove(staging)


def keep(made, staging):
    """The run's result replaces the last: the old one goes, names freed by it go back to the new objects"""
    kept = {item.as_pointer() for item in made}
    remove_tagged(kept)
    old = bpy.data.collections.get(AGENT_COLLECTION)
    if old is not None:
        bpy.data.collections.remove(old)
    staging.name = AGENT_COLLECTION
    for item in made:
        item[AGENT_TAG] = True
        base = item.name.rsplit('.', 1)[0] if isinstance(item, bpy.types.Object) and item.name[-4:-3] == '.' and item.name[-3:].isdigit() else None
        if base is not None and bpy.data.objects.get(base) is None:
            item.name = base


def remove_tagged(kept):
    """Removes what earlier runs made, except `kept`; returns how many"""
    removed = 0
    for obj in [item for item in bpy.data.objects if item.get(AGENT_TAG) and item.as_pointer() not in kept]:
        bpy.data.objects.remove(obj)
        removed += 1
    for kind in DATA_KINDS:
        for item in [item for item in getattr(bpy.data, kind, []) if item.get(AGENT_TAG) and item.as_pointer() not in kept]:
            remove_datablock(item)
            removed += 1
    return removed


def remove_datablock(item):
    """Removes a datablock from whichever of `bpy.data`'s lists holds it; one already gone is skipped"""
    try:
        name = item.name
    except ReferenceError:
        return
    for kind in DATA_KINDS:
        if kind == 'objects':
            continue
        owner = getattr(bpy.data, kind, None)
        if owner is not None and owner.get(name) == item:
            owner.remove(item)
            return


# Guard


def app_objects(scene):
    collections = [bpy.data.collections.get(name) for name in (MANAGED_COLLECTION, STUDIO_COLLECTION)]
    objects = {obj for collection in collections if collection is not None for obj in collection.all_objects}
    objects.update(obj for obj in bpy.data.objects if obj.get('mm_owner') == OWNER)
    return objects


class Guard:
    """What a scene script may not change: each app object's placement, parent, visibility, data, materials,
    modifiers, constraints, drivers, keys and custom properties, and the Scene's settings. `restore` puts back
    what can be and says what changed."""

    def __init__(self, scene):
        self.scene = scene
        self.objects = {obj.as_pointer(): (obj, obj.name, state_of(obj)) for obj in app_objects(scene)}
        self.scene_state = scene_state(scene)

    def restore(self):
        """Puts app objects back; returns what changed in words and the holder IDs whose sync has to be applied again"""
        changed, relink = [], set()
        alive = {obj.as_pointer(): obj for obj in bpy.data.objects}
        for pointer, (obj, name, state) in self.objects.items():
            current = alive.get(pointer)
            if current is None:
                changed.append('deleted %s' % name)
                relink.add('*')
                continue
            now = state_of(current)
            if now == state:
                continue
            fields = [field for field in state if state[field] != now[field]]
            changed.append('%s (%s)' % (name, ', '.join(fields)))
            put_back(current, state, now)
            if current.get('mm_role') in ('piece', 'marble') and isinstance(current.get('mm_id'), str):
                relink.add(current['mm_id'])
            elif 'keys' in fields or 'drivers' in fields:
                relink.add('*')
        now = scene_state(self.scene)
        if now != self.scene_state:
            fields = [field for field in self.scene_state if self.scene_state[field] != now[field]]
            changed.append('the Scene (%s)' % ', '.join(fields))
            put_back_scene(self.scene, self.scene_state)
        return changed, sorted(relink)


def state_of(obj):
    animation = obj.animation_data
    action = animation.action if animation is not None else None
    return {
        'placement': tuple(round(value, 6) for row in obj.matrix_basis for value in row),
        'parent': obj.parent.as_pointer() if obj.parent is not None else None,
        'visibility': (obj.hide_render, obj.hide_viewport),
        'data': obj.data.as_pointer() if obj.data is not None else None,
        'materials': tuple((slot.link, slot.material.as_pointer() if slot.material else None) for slot in obj.material_slots),
        'modifiers': tuple(modifier.name for modifier in obj.modifiers),
        'constraints': tuple(constraint.name for constraint in obj.constraints),
        'drivers': tuple((fcurve.data_path, fcurve.array_index, fcurve.driver.expression) for fcurve in (animation.drivers if animation is not None else [])),
        'keys': (action.as_pointer() if action is not None else None, sum(len(curve.keyframe_points) for curve in fcurves_of(obj))),
        'properties': json.dumps({key: plain(obj[key]) for key in obj.keys() if not key.startswith('_')}, sort_keys=True, default=str),
    }


def fcurves_of(obj):
    animation = obj.animation_data
    if animation is None or animation.action is None:
        return []
    try:
        from bpy_extras import anim_utils
        channelbag = anim_utils.animdata_get_channelbag_for_assigned_slot(animation)
        return list(channelbag.fcurves) if channelbag is not None else []
    except (ImportError, AttributeError):
        return list(getattr(animation.action, 'fcurves', []))


def plain(value):
    if hasattr(value, 'to_dict'):
        return value.to_dict()
    if hasattr(value, 'to_list'):
        return value.to_list()
    if isinstance(value, float):
        return round(value, 6)
    return value


def put_back(obj, state, now):
    by_pointer = {item.as_pointer(): item for item in bpy.data.objects}
    if now['parent'] != state['parent']:
        obj.parent = by_pointer.get(state['parent']) if state['parent'] is not None else None
    if now['placement'] != state['placement']:
        values = state['placement']
        from mathutils import Matrix
        obj.matrix_basis = Matrix([values[0:4], values[4:8], values[8:12], values[12:16]])
    obj.hide_render, obj.hide_viewport = state['visibility']
    if now['data'] != state['data'] and obj.data is not None:
        data = next((item for kind in ('meshes', 'curves', 'lights', 'cameras', 'fonts') for item in getattr(bpy.data, kind) if item.as_pointer() == state['data']), None)
        if data is not None:
            obj.data = data
    if now['materials'] != state['materials']:
        materials = {item.as_pointer(): item for item in bpy.data.materials}
        for slot, (link, pointer) in zip(obj.material_slots, state['materials']):
            slot.link = link
            slot.material = materials.get(pointer)
    for modifier in [item for item in obj.modifiers if item.name not in state['modifiers']]:
        obj.modifiers.remove(modifier)
    for constraint in [item for item in obj.constraints if item.name not in state['constraints']]:
        obj.constraints.remove(constraint)
    if obj.animation_data is not None:
        kept = {(path, index) for path, index, _expression in state['drivers']}
        for fcurve in [item for item in obj.animation_data.drivers if (item.data_path, item.array_index) not in kept]:
            obj.animation_data.drivers.remove(fcurve)
        for fcurve in obj.animation_data.drivers:
            expression = next((item[2] for item in state['drivers'] if item[:2] == (fcurve.data_path, fcurve.array_index)), None)
            if expression is not None and fcurve.driver.expression != expression:
                fcurve.driver.expression = expression
    if now['properties'] != state['properties']:
        saved = json.loads(state['properties'])
        for key in [key for key in obj.keys() if not key.startswith('_') and key not in saved]:
            del obj[key]
        for key, value in saved.items():
            if plain(obj.get(key)) != value and not isinstance(value, dict):
                obj[key] = value


def scene_state(scene):
    values = {}
    for path in SCENE_SETTINGS:
        owner = scene
        for part in path.split('.')[:-1]:
            owner = getattr(owner, part)
        values[path] = round(getattr(owner, path.split('.')[-1]), 6)
    values['camera'] = scene.camera.as_pointer() if scene.camera is not None else None
    values['world'] = scene.world.as_pointer() if scene.world is not None else None
    animation = scene.animation_data
    values['drivers'] = tuple((fcurve.data_path, fcurve.array_index) for fcurve in (animation.drivers if animation is not None else []))
    values['properties'] = tuple(sorted(key for key in scene.keys() if not key.startswith('_')))
    return values


def put_back_scene(scene, state):
    for path in SCENE_SETTINGS:
        owner = scene
        for part in path.split('.')[:-1]:
            owner = getattr(owner, part)
        name = path.split('.')[-1]
        current = getattr(owner, name)
        setattr(owner, name, type(current)(state[path]))
    by_pointer = {item.as_pointer(): item for item in bpy.data.objects}
    scene.camera = by_pointer.get(state['camera'])
    worlds = {item.as_pointer(): item for item in bpy.data.worlds}
    scene.world = worlds.get(state['world'])
    if scene.animation_data is not None:
        kept = set(state['drivers'])
        for fcurve in [item for item in scene.animation_data.drivers if (item.data_path, item.array_index) not in kept]:
            scene.animation_data.drivers.remove(fcurve)
    for key in [key for key in scene.keys() if not key.startswith('_') and key not in state['properties']]:
        del scene[key]
