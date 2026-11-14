"""The agent's Blender script: `agent/scene.py` in the package, run after every sync into its own collection.

Contract (the film-look guide says it for agents):

- The script runs with `bpy` and `mm` after each `apply_scene`, and with `run_agent_script` on `blender.runScript`.
  What it makes goes into `Made by Agent`, emptied and made again on every run, so the script describes the
  result rather than changing it step by step. An object it leaves elsewhere is moved there and named in `moved`.
- It reads anything: holders, skins, the Scene's and holders' Triggers, Markers, Struck Notes. It changes only what
  it made. A change to anything else fails the run and `changed` names each one: an app object (anything under
  MidiMarble or on the screen, and which collection it is in), a material, mesh or world that was there before the run,
  and the Scene's and the screen scene's frame range, frame rate, size, render engine, view settings, camera, world,
  compositor and timeline markers. What can be put back is put back and the sync is applied again for the rest; a
  changed material, mesh or world can't be put back, so it stays changed until the person undoes it.
- Every driver it makes must be a simple expression, which Blender runs without Python, so the film plays what the
  preview showed; one that isn't fails the run.
- A run that fails keeps the last good result. The report is `{ran, ok, objects, ms, error?: {file, line, message,
  traceback}, changed?, slowDrivers?, moved?}`.

A short AST check refuses what a scene script never needs and could break the package or the film with: subprocess,
sockets, `os.system`, `eval`, `exec`, opening, writing or deleting a file, Blender's save, open, read and quit operators,
and `bpy.app.handlers`, `bpy.app.timers` and `bpy.app.driver_namespace`, which run in this Blender and not in the film's.
It follows a name through `import … as`, `from … import` and a plain `name = …`, no further. Blender has no sandbox: this
catches likely mistakes and stops nobody who means harm (the agent already runs on the person's Mac).
"""
import ast
import json
import time
import traceback
from pathlib import Path

import bpy
import numpy as np

from . import screen, studio, triggers
from .util import APP_COLOR, MANAGED_COLLECTION, OWNER, find_collection

AGENT_COLLECTION = 'Made by Agent'
STAGING_COLLECTION = 'Made by Agent · next run'
SCRIPT = 'agent/scene.py'
AGENT_TAG = 'mm_agent'
# What a run may make, removed again before the next run makes it anew
DATA_KINDS = (
    'objects', 'meshes', 'curves', 'materials', 'node_groups', 'lights', 'cameras', 'images', 'textures', 'actions',
    'collections', 'fonts', 'particles', 'grease_pencils', 'metaballs', 'lattices', 'volumes', 'pointclouds',
    'worlds', 'scenes', 'armatures', 'texts',
)
DENIED_MODULES = {'subprocess', 'socket', 'shutil', 'multiprocessing', 'urllib', 'http', 'requests', 'ctypes', 'asyncio'}
DENIED_CALLS = ('eval', 'exec', 'compile', '__import__', 'os.system', 'os.popen', 'os.remove', 'os.unlink', 'os.rmdir',
                'os.removedirs', 'os.truncate', 'os.rename', 'os.renames', 'os.replace', 'os.kill', 'os.fork', 'os.exec', 'os.spawn')
DENIED_OPERATORS = ('wm.save', 'wm.open_mainfile', 'wm.read_', 'wm.quit_blender', 'wm.revert_mainfile', 'wm.recover')
# Runs in the live Blender only, never in the film's own copy, so the film would differ from the preview
DENIED_APP = ('handlers', 'timers', 'driver_namespace')
# A `pathlib.Path`'s writes, refused by name whatever they are called on, as nothing in `bpy` is called these; and
# `unlink()` without an object to unlink, which is a path's and not a collection's
DENIED_METHODS = ('write_text', 'write_bytes', 'rmdir', 'touch', 'symlink_to', 'hardlink_to')
SCENE_SETTINGS = ('frame_start', 'frame_end', 'render.fps', 'render.fps_base', 'render.resolution_x', 'render.resolution_y',
                  'render.engine', 'render.film_transparent', 'view_settings.view_transform', 'view_settings.look',
                  'view_settings.exposure', 'view_settings.gamma')
# Datablocks a script may read and use on what it makes, and not change; they can't be put back
GUARDED_DATA = (('materials', 'material'), ('meshes', 'mesh'), ('worlds', 'world'))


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
    staging.color_tag = APP_COLOR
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
        managed = find_collection(MANAGED_COLLECTION)
        self._managed = list(managed.all_objects) if managed is not None else []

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
        """Struck Notes: a point per struck note with `time`, `pitch`, `velocity`, `marble` and `piece`"""
        return triggers.events_object()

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
    """Refuses a script that can't be compiled or uses what a scene script never needs; None when it may run"""
    try:
        tree = ast.parse(source, SCRIPT)
    except SyntaxError as error:
        return {'file': SCRIPT, 'line': error.lineno, 'message': 'SyntaxError: %s' % error.msg, 'traceback': traceback.format_exception_only(type(error), error)[-1].strip()}
    names = aliases(tree)
    for node in ast.walk(tree):
        refusal = None
        if isinstance(node, ast.Import):
            refusal = next(('import %s' % alias.name for alias in node.names if denied_name(alias.name)), None)
        elif isinstance(node, ast.ImportFrom):
            refusal = next(('from %s import %s' % (node.module, alias.name) for alias in node.names if denied_name('%s.%s' % (node.module or '', alias.name))), None)
        elif isinstance(node, ast.Attribute):
            name = resolved(dotted(node), names)
            if node.attr in DENIED_APP and (name.startswith('bpy.app.') or not name or not name.startswith('bpy.')):
                refusal = 'bpy.app.%s' % node.attr
        elif isinstance(node, ast.Call):
            name = resolved(dotted(node.func), names)
            method = node.func.attr if isinstance(node.func, ast.Attribute) else None
            if denied_name(name):
                refusal = name + '()'
            elif method in DENIED_METHODS or (method == 'unlink' and not node.args):
                refusal = '.%s()' % method
            elif (name == 'open' and opens_for_writing(node, 1)) or (method == 'open' and name != 'os.open' and opens_for_writing(node, 0)):
                refusal = 'open() for writing'
        if refusal is not None:
            return {'file': SCRIPT, 'line': getattr(node, 'lineno', None), 'message': '%s is not allowed in scene.py. The script only makes objects and simple-expression drivers; the app saves the scene, and files you write go through your own tools.' % refusal}
    return None


def denied_name(name):
    """Whether a module, a function or an operator by its full dotted name is one a scene script may not use"""
    if name.split('.')[0] in DENIED_MODULES or name in DENIED_CALLS:
        return True
    if any(name.startswith(prefix + '.') or name.startswith(prefix + '_') or name.startswith(prefix) and prefix in ('os.exec', 'os.spawn') for prefix in DENIED_CALLS if prefix.startswith('os.')):
        return True
    if name.startswith('bpy.app.') and name.split('.')[2] in DENIED_APP:
        return True
    return name.startswith('bpy.ops.') and any(name[len('bpy.ops.'):].startswith(operator) for operator in DENIED_OPERATORS)


def aliases(tree):
    """What each name the script binds stands for, as a dotted name: `import os as o` (`o` is `os`), `from os import
    remove as rm` (`rm` is `os.remove`), `ops = bpy.ops.wm`"""
    names = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.asname is not None:
                    names[alias.asname] = alias.name
        elif isinstance(node, ast.ImportFrom) and node.module:
            for alias in node.names:
                names[alias.asname or alias.name] = '%s.%s' % (node.module, alias.name)
        elif isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name) and dotted(node.value):
            names[node.targets[0].id] = dotted(node.value)
    return names


def resolved(name, names):
    """A dotted name with its first part followed through the script's own names"""
    for _ in range(8):
        head, _dot, rest = name.partition('.')
        if head not in names or names[head] == head:
            break
        name = names[head] + ('.' + rest if rest else '')
    return name


def dotted(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return dotted(node.value) + '.' + node.attr
    return ''


def opens_for_writing(call, position):
    """Whether an `open` asks to write; its mode is the argument at `position`, 1 for `open(path, mode)` and 0 for a path's own"""
    mode = call.args[position] if len(call.args) > position else next((keyword.value for keyword in call.keywords if keyword.arg == 'mode'), None)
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
    managed = find_collection(MANAGED_COLLECTION)
    objects = set(managed.all_objects) if managed is not None else set()
    objects.update(obj for obj in bpy.data.objects if obj.get('mm_owner') == OWNER)
    return objects


class Guard:
    """What a scene script may not change: each app object's placement, parent, collections, visibility, data,
    materials, modifiers, constraints, drivers, keys and custom properties; the materials, meshes and worlds that were
    there before the run; and the settings of the Scene and of the screen's scene. `restore` puts back what can be and
    says what changed."""

    def __init__(self, scene):
        self.scene = scene
        self.objects = {obj.as_pointer(): (obj, obj.name, state_of(obj)) for obj in app_objects(scene)}
        self.scenes = [(item, words, scene_state(item)) for item, words in ((scene, 'the Scene'), (screen.screen_scene(), 'the screen scene')) if item is not None]
        self.data = data_state()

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
        for scene, words, state in self.scenes:
            now = scene_state(scene)
            if now != state:
                changed.append('%s (%s)' % (words, ', '.join(field for field in state if state[field] != now[field])))
                put_back_scene(scene, state)
        now = data_state()
        for key, (name, words, state) in self.data.items():
            if key not in now:
                changed.append('deleted %s %s' % (words, name))
            elif now[key][2] != state:
                changed.append('%s %s' % (words, name))
            else:
                continue
            relink.add('*')
        return changed, sorted(relink)


def data_state():
    """A fingerprint of each material, mesh and world that isn't the script's own, by kind and pointer"""
    state = {}
    for kind, words in GUARDED_DATA:
        for item in getattr(bpy.data, kind):
            if not item.get(AGENT_TAG):
                state[(kind, item.as_pointer())] = (item.name, words, mesh_print(item) if kind == 'meshes' else tree_print(item))
    return state


def mesh_print(mesh):
    """A mesh's name, counts, materials and where its points are, summed: enough to see an edit"""
    points = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', points)
    return (mesh.name, len(mesh.vertices), len(mesh.polygons), tuple(material.as_pointer() if material else None for material in mesh.materials),
            round(float(points.sum()), 3), round(float(np.abs(points).sum()), 3))


def tree_print(owner):
    """A material's or world's name, nodes and links, and the values its unlinked inputs hold; an animated tree's values
    move with the frame, so only its shape counts"""
    tree = owner.node_tree
    if tree is None:
        return (owner.name,)
    links = tuple(sorted((link.from_node.name, link.from_socket.identifier, link.to_node.name, link.to_socket.identifier) for link in tree.links))
    if tree.animation_data is not None:
        return (owner.name, tuple(node.name for node in tree.nodes), links)
    values = tuple((node.name, node.bl_idname, node.mute, tuple(socket_value(socket) for socket in node.inputs if not socket.is_linked)) for node in tree.nodes)
    return (owner.name, values, links)


def socket_value(socket):
    value = getattr(socket, 'default_value', None)
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return round(value, 5)
    try:
        return tuple(round(float(part), 5) for part in value)
    except TypeError:
        return getattr(value, 'name', str(value))


def state_of(obj):
    animation = obj.animation_data
    action = animation.action if animation is not None else None
    return {
        'placement': tuple(round(value, 6) for row in obj.matrix_basis for value in row),
        'parent': obj.parent.as_pointer() if obj.parent is not None else None,
        'collections': tuple(sorted(collection.name for collection in obj.users_collection)),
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
    if now['collections'] != state['collections']:
        homes = [bpy.data.collections.get(name) or next((item.collection for item in bpy.data.scenes if item.collection.name == name), None) for name in state['collections']]
        for home in [home for home in homes if home is not None and obj.name not in home.objects]:
            home.objects.link(obj)
        for collection in [item for item in obj.users_collection if item.name not in state['collections']]:
            collection.objects.unlink(obj)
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
        value = getattr(owner, path.split('.')[-1])
        values[path] = round(value, 6) if isinstance(value, float) else value
    values['camera'] = scene.camera.as_pointer() if scene.camera is not None else None
    values['world'] = scene.world.as_pointer() if scene.world is not None else None
    animation = scene.animation_data
    values['drivers'] = tuple((fcurve.data_path, fcurve.array_index) for fcurve in (animation.drivers if animation is not None else []))
    values['properties'] = tuple(sorted(key for key in scene.keys() if not key.startswith('_')))
    values['compositor'] = scene.compositing_node_group.as_pointer() if getattr(scene, 'compositing_node_group', None) is not None else None
    values['markers'] = tuple(sorted((marker.name, marker.frame) for marker in scene.timeline_markers))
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
    if hasattr(scene, 'compositing_node_group'):
        groups = {item.as_pointer(): item for item in bpy.data.node_groups}
        scene.compositing_node_group = groups.get(state['compositor'])
    if tuple(sorted((marker.name, marker.frame) for marker in scene.timeline_markers)) != state['markers']:
        scene.timeline_markers.clear()
        for name, frame in state['markers']:
            scene.timeline_markers.new(name, frame=frame)
