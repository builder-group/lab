"""The Blender round trip on a small package: the agent's `agent/scene.py` (its collection, a re-run replacing the last,
the error report with line and traceback keeping the last good result, the refusals, a changed app object put back),
Open in Blender selecting a body's skin and a Decor item by ID, and Make a Copy writing a skin as an asset the worker
loads again.

Part of `blender:check`.

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_agent_script.py
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import hand_triggers  # noqa: E402

from mm_worker import agent_script, assets, decor  # noqa: E402
from mm_worker.ops import Worker  # noqa: E402
from mm_worker.util import MANAGED_COLLECTION  # noqa: E402

FPS = 30.0
DURATION = 1.0
PLATFORM = {'length': 0.06, 'thickness': 0.008, 'depth': 0.03}
FAILURES = []

RING = '''import math
holder = mm.holder('platform-1')
bpy.ops.mesh.primitive_torus_add(major_radius=0.03, minor_radius=0.002, rotation=(math.pi / 2, 0, 0))
ring = mm.add(bpy.context.active_object)
ring.name = 'Hit Ring'
ring.location = holder.matrix_world.translation
for axis in range(3):
    mm.drive(ring, 'scale', holder, 'Hit · since', '1 + 0.5*exp(-var/0.08)', axis)
'''


def check(condition, message):
    print(('ok   ' if condition else 'FAIL ') + message)
    if not condition:
        FAILURES.append(message)


def write_package(root):
    motion = root / '.cache' / 'motion'
    motion.mkdir(parents=True, exist_ok=True)
    times = np.arange(0, 31) / FPS
    records = np.stack([times, np.zeros_like(times), 0.4 - 0.5 * times, np.zeros_like(times)], axis=1).astype('<f4')
    records.tofile(motion / 'marble-1.bin')
    pieces = [{
        'id': 'platform-1', 'name': 'Platform 1', 'type': 'platform', 'params': PLATFORM, 'position': {'x': 0.0, 'y': 0.2},
        'angle': 0.0, 'wallOffset': 0.0, 'hitTimes': [0.5], 'motionPath': None, 'sampleCount': 0, 'skin': None, 'color': '#e2a33b',
    }]
    description = {
        'version': 1, 'projectId': 'check', 'revision': 1, 'fps': FPS, 'duration': DURATION,
        'frame': {'width': 1080, 'height': 1920}, 'theme': 'studio',
        'marbles': [{'id': 'marble-1', 'name': 'Marble 1', 'radius': 0.01, 'color': '#d94f4f', 'motionPath': '.cache/motion/marble-1.bin', 'sampleCount': len(records)}],
        'pieces': pieces,
        'decor': [{'id': 'decor:star-1', 'name': 'Star 1', 'item': 'star', 'position': {'x': 0.1, 'y': 0.3}, 'scale': 1.0, 'rotation': 0.0}],
    }
    description['triggers'] = hand_triggers.triggers_for(pieces, FPS, DURATION)
    (root / '.cache' / 'scene.json').write_text(json.dumps(description))


def write_script(root, source):
    (root / 'agent').mkdir(exist_ok=True)
    (root / 'agent' / 'scene.py').write_text(source)


def agent_objects():
    collection = bpy.data.collections.get(agent_script.AGENT_COLLECTION)
    return sorted(obj.name for obj in collection.objects) if collection is not None else []


def holder(mm_id):
    return next(obj for obj in bpy.data.collections[MANAGED_COLLECTION].all_objects if obj.get('mm_id') == mm_id and obj.type == 'EMPTY')


def main():
    root = Path(tempfile.mkdtemp(prefix='mm-agent-')) / 'Check.marble'
    root.mkdir(parents=True)
    write_package(root)
    bpy.ops.wm.read_homefile(use_empty=True)
    worker = Worker(root)
    apply = {'descriptionPath': '.cache/scene.json'}

    report = worker.handle('apply_scene', apply)
    check(report['agentScript'] == {'ran': False, 'removed': 0}, 'without agent/scene.py nothing runs: %s' % report['agentScript'])

    # The ring: made in the agent's collection, driven by the platform's Trigger with a simple expression
    write_script(root, RING)
    report = worker.handle('apply_scene', apply)['agentScript']
    check(report.get('ok') is True and report['objects'] == 1, 'scene.py runs after the sync: %s' % report)
    check(agent_objects() == ['Hit Ring'], 'the ring is in Made by Agent: %s' % agent_objects())
    ring = bpy.data.objects['Hit Ring']
    drivers = ring.animation_data.drivers
    check(len(drivers) == 3 and all(fcurve.driver.is_simple_expression and fcurve.driver.is_valid for fcurve in drivers), 'its drivers are simple and valid')
    scene = bpy.context.scene
    scene.frame_set(int(0.5 * FPS))
    pulsed = ring.scale[0]
    scene.frame_set(int(0.9 * FPS))
    check(pulsed > 1.4 and ring.scale[0] < pulsed, 'it pulses on the hit (%.2f) and settles (%.2f)' % (pulsed, ring.scale[0]))
    check('Hit Ring' not in [item['name'] for item in decor.report_user_objects(scene)], "what the script makes isn't Made in Blender")

    # A re-run replaces the last: one ring, with its name
    meshes = len(bpy.data.meshes)
    report = worker.handle('run_agent_script', apply)
    check(report['ok'] and agent_objects() == ['Hit Ring'] and len(bpy.data.meshes) == meshes, 'a re-run replaces the last result, name and data included')

    # An error: file, line and traceback, and the last good ring stays
    write_script(root, RING + "\nmm.holder('platform-1').name.upper()\nundefined_name + 1\n")
    report = worker.handle('run_agent_script', apply)
    error = report.get('error') or {}
    check(report['ok'] is False and error.get('file') == 'agent/scene.py' and error.get('line') == 11, 'an error names the file and line: %s' % error)
    check('NameError' in error.get('message', '') and 'line 11' in error.get('traceback', ''), 'with the message and traceback')
    check(agent_objects() == ['Hit Ring'] and 'Hit Ring.001' not in bpy.data.objects, 'the last good result stays')

    # Refused before it runs
    write_script(root, 'import subprocess\nsubprocess.run(["ls"])\n')
    report = worker.handle('run_agent_script', apply)
    check(report['ok'] is False and report['error']['line'] == 1 and 'not allowed' in report['error']['message'], 'subprocess is refused: %s' % report['error'])
    write_script(root, 'bpy.ops.wm.save_mainfile()\n')
    check(worker.handle('run_agent_script', apply)['ok'] is False, 'saving the scene is refused')

    # What runs in this Blender and not in the film's, and writes under another name, are refused too; what a scene
    # script does every day is not
    refused = (
        'bpy.app.handlers.frame_change_post.append(print)', 'handlers = bpy.app.handlers\nhandlers.frame_change_pre.append(print)',
        'from bpy.app import handlers', 'from bpy.app.handlers import persistent', 'bpy.app.driver_namespace["f"] = print',
        'bpy.app.timers.register(print)', 'app = bpy.app\napp.timers.register(print)',
        'from os import remove\nremove("x")', 'import os as o\no.remove("x")', 'from os import unlink as gone\ngone("x")', 'import os\nos.execv("a", [])',
        'from pathlib import Path\nPath("x").write_text("y")', 'from pathlib import Path\nPath("x").unlink()', 'from pathlib import Path\nPath("x").open("w")',
        'ops = bpy.ops.wm\nops.save_mainfile()', 'from bpy import ops\nops.wm.save_as_mainfile(filepath="x")', 'wm = bpy.ops.wm\nsave = wm.save_mainfile\nsave()',
        'import subprocess as sp', 'from shutil import rmtree',
    )
    allowed = (
        'mm.collection.objects.unlink(obj)', 'items.remove(x)', 'name = text.replace("a", "b")', 'bpy.data.objects.remove(obj)', 'open("x").read()',
        'from pathlib import Path\nPath("x").read_text()', 'import os\npath = os.path.join("a", "b")', 'bpy.ops.mesh.primitive_cube_add()',
        'version = bpy.app.version', 'from math import sin', 'bpy.context.scene.frame_set(3)',
    )
    passed = [source for source in refused if agent_script.check_source(source) is None]
    check(not passed, 'handlers, timers, the driver namespace and writes under another name are refused: %s' % passed)
    stopped = [source for source in allowed if agent_script.check_source(source) is not None]
    check(not stopped, 'everyday calls pass the check: %s' % stopped)

    # A slow driver fails the run
    write_script(root, RING.replace("'1 + 0.5*exp(-var/0.08)'", "'1 + bpy.context.scene.frame_current'"))
    report = worker.handle('run_agent_script', apply)
    check(report['ok'] is False and report.get('slowDrivers'), 'a driver that needs Python fails the run: %s' % report.get('error', {}).get('message', '')[:80])
    check(agent_objects() == ['Hit Ring'], 'and keeps the last good ring')

    # Changing an app object: put back, reported, and the holder is the app's again
    platform = holder('platform-1')
    before = tuple(platform.location)
    write_script(root, RING + "\nmm.holder('platform-1').location.x += 0.5\nmm.holder('platform-1')['mine'] = 1\n")
    report = worker.handle('apply_scene', apply)['agentScript']
    platform = holder('platform-1')
    check(report['ok'] is False and any('Platform 1' in item for item in report.get('changed', [])), 'a moved holder fails the run: %s' % report.get('changed'))
    check(tuple(platform.location) == before and 'mine' not in platform, 'and is put back')
    check(next(item for item in worker.handle('inspect', {})['holders'] if item['mmId'] == 'platform-1')['link'] == 'linked', 'and stays linked')

    # Changing a material, a mesh, the world or the Scene's look fails the run and names each; the Scene is put back
    skin = next(child for child in holder('platform-1').children if child.get('mm_skin'))
    mesh = next(obj.data for obj in [skin, *skin.children_recursive] if obj.type == 'MESH')
    material = next(slot.material for obj in [skin, *skin.children_recursive] for slot in obj.material_slots if slot.material and slot.material.node_tree)
    scene = bpy.context.scene
    engine, transform, markers = scene.render.engine, scene.view_settings.view_transform, len(scene.timeline_markers)
    studio_collection = next(collection.name for collection in holder('platform-1').users_collection)
    for words, line in (
        ('material %s' % material.name, "bpy.data.materials[%r].node_tree.nodes.new('ShaderNodeRGB')" % material.name),
        ('mesh %s' % mesh.name, "bpy.data.meshes[%r].vertices[0].co.x += 0.01" % mesh.name),
        ('world %s' % scene.world.name, "bpy.context.scene.world.node_tree.nodes.new('ShaderNodeRGB')"),
        ('the Scene (render.engine', "bpy.context.scene.render.engine = 'CYCLES'"),
        ('the Scene (view_settings.view_transform', "bpy.context.scene.view_settings.view_transform = 'Raw'"),
        ('the Scene (markers', "bpy.context.scene.timeline_markers.new('Mine', frame=3)"),
        ('Platform 1 (collections', "bpy.context.scene.collection.objects.link(mm.holder('platform-1'))"),
    ):
        write_script(root, RING + '\n' + line + '\n')
        report = worker.handle('run_agent_script', apply)
        check(report['ok'] is False and any(item.startswith(words) for item in report.get('changed', [])), 'changing %s fails the run: %s' % (words.split(' (')[-1], report.get('changed')))
    check((scene.render.engine, scene.view_settings.view_transform, len(scene.timeline_markers)) == (engine, transform, markers), 'the Scene\'s engine, view and markers are put back')
    check([collection.name for collection in holder('platform-1').users_collection] == [studio_collection], 'and the holder is back in its collection only')
    check(agent_objects() == ['Hit Ring'], 'and the last good ring stays')

    # A world, a scene, an armature and a text the script made go with a failed run, and are made once by a good one
    makes = "bpy.data.worlds.new('W'); bpy.data.scenes.new('S'); bpy.data.armatures.new('A'); bpy.data.texts.new('T')\n"
    counts = lambda: (len(bpy.data.worlds), len(bpy.data.scenes), len(bpy.data.armatures), len(bpy.data.texts))  # noqa: E731
    before = counts()
    write_script(root, makes + 'nothing_here\n')
    check(worker.handle('run_agent_script', apply)['ok'] is False and counts() == before, 'a failed run leaves no world, scene, armature or text behind')
    write_script(root, makes)
    worker.handle('run_agent_script', apply)
    once = counts()
    check(worker.handle('run_agent_script', apply)['ok'] and counts() == once and once == tuple(count + 1 for count in before), 'a good run makes them once, however often it runs')

    # A script that makes objects elsewhere has them moved into its collection
    write_script(root, "bpy.context.scene.collection.objects.link(bpy.data.objects.new('Loose', None))\n")
    report = worker.handle('run_agent_script', apply)
    check(report['ok'] and report.get('moved') == ['Loose'] and agent_objects() == ['Loose'], 'an object made elsewhere is moved in and named: %s' % report.get('moved'))

    # Open in Blender selects a body's skin and a Decor item, by ID
    selected = worker.handle('select_objects', {'ids': ['platform-1']})
    check(selected['active'] == 'Platform 1 skin' and 'Platform 1 skin' in selected['selected'], 'a piece selects its skin: %s' % selected)
    selected = worker.handle('select_objects', {'ids': ['decor:star-1']})
    check(selected['selected'] == ['Star 1'], 'a Decor item selects itself: %s' % selected)

    # Make a Copy: the skin as an asset that loads again with its reaction part
    copied = worker.handle('copy_skin', {'id': 'platform-1', 'path': '.cache/skin-copy/check/asset.blend', 'layout': 'box', 'thickness': PLATFORM['thickness'], 'reaction': 'press'})
    template, _manifest, problem = assets.load_asset(root, '.cache/skin-copy/check/asset.blend', {})
    check(copied['parts'] >= 1 and template is not None and problem is None, 'Make a Copy writes an asset the worker loads: %s' % copied)
    names = [obj.name for obj in template.all_objects] if template is not None else []
    check(any(name.startswith('MM_REACT_') for name in names), 'its reacting part keeps On Hit: %s' % names)
    tops = [corner.z for obj in template.all_objects if obj.type == 'MESH' for corner in assets.world_corners(obj)] if template else []
    check(tops and abs(max(tops)) < 0.003, 'its origin is on the contact face (top at %.4f)' % (max(tops) if tops else -1))

    # Without scene.py the agent's collection goes
    (root / 'agent' / 'scene.py').unlink()
    report = worker.handle('apply_scene', apply)['agentScript']
    check(report['ran'] is False and bpy.data.collections.get(agent_script.AGENT_COLLECTION) is None and 'Loose' not in bpy.data.objects, 'removing scene.py removes what it made')

    shutil.rmtree(root.parent, ignore_errors=True)
    if FAILURES:
        raise SystemExit('%d failed' % len(FAILURES))
    print('check_agent_script: all passed')


main()
