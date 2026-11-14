"""Triggers as the app writes them, on the exported Jingle Bells package (two Markers, a tempo): a piece's channels at frames
around a hit, the reactions reading `Hit · since` exactly as they read `mm_hit` before, the copies on a skin, a Marker's
`on` and `progress`, the timeline markers, the Events object, that every app-made driver is a simple expression, that
re-applying keeps every source the same object, and that an Attribute node reads a name of this scheme.

Part of `blender:check`, after `tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30`.

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_triggers.py
"""
import json
import math
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker.ops import Worker  # noqa: E402
from mm_worker.util import MANAGED_COLLECTION  # noqa: E402

PACKAGE = Path(__file__).resolve().parents[2] / '.local' / 'preview' / 'package'
FAILURES = []


def check(condition, message):
    print(('ok   ' if condition else 'FAIL ') + message)
    if not condition:
        FAILURES.append(message)


def fcurve_of(owner, name):
    channelbag = None
    animation = owner.animation_data
    if animation is not None and animation.action is not None:
        from bpy_extras import anim_utils
        channelbag = anim_utils.animdata_get_channelbag_for_assigned_slot(animation)
    return next((curve for curve in (channelbag.fcurves if channelbag else []) if curve.data_path == '["%s"]' % name), None)


def keys_of(channel):
    return np.asarray(channel['keys'], dtype=np.float64).reshape(-1, 2)


def main():
    path = PACKAGE / '.cache' / 'scene.json'
    if not path.is_file():
        raise SystemExit('Run `tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30` first')
    description = json.loads(path.read_text())
    triggers = description['triggers']
    fps = description['fps']
    bpy.ops.wm.read_homefile(use_empty=True)
    worker = Worker(PACKAGE)
    report = worker.handle('apply_scene', {'descriptionPath': '.cache/scene.json'})
    scene = bpy.context.scene
    managed = bpy.data.collections[MANAGED_COLLECTION]
    holders = {obj['mm_id']: obj for obj in managed.all_objects if obj.get('mm_role') in ('piece', 'marble')}

    check(report['triggers']['keys'] > 0, 'apply writes Trigger keys (%d)' % report['triggers']['keys'])
    check(report['triggers']['slowDrivers'] == [], 'every app-made driver is a simple expression: %s' % report['triggers']['slowDrivers'][:3])
    drivers = [fcurve.driver for obj in managed.all_objects if obj.animation_data for fcurve in obj.animation_data.drivers]
    check(drivers and all(driver.is_simple_expression for driver in drivers), '%d drivers, all simple' % len(drivers))

    # A struck platform with a pressing bar: every key the app sent, and their shape around its first hit
    def bar_of(holder):
        return next((obj for obj in managed.all_objects if obj.parent and obj.parent.parent == holder and obj.get('mm_part') == 'bar'
                     and obj.animation_data and any(curve.data_path == 'location' for curve in obj.animation_data.drivers)), None)

    def is_struck(item):
        return keys_of(next(c for c in item['channels'] if c['name'] == 'Hit · count'))[-1, 1] >= 1

    platform_id = next(item['id'] for item in triggers['holders'] if item['id'] in holders and is_struck(item) and bar_of(holders[item['id']]))
    channels = {c['name']: c for c in next(item for item in triggers['holders'] if item['id'] == platform_id)['channels']}
    holder = holders[platform_id]
    for name, channel in channels.items():
        curve = fcurve_of(holder, name)
        keys = keys_of(channel)
        worst = max(abs(curve.evaluate(frame) - value) for frame, value in keys) if curve else math.inf
        check(worst < 1e-3, '%s on %s holds the app\'s %d keys (worst %.5f)' % (name, platform_id, len(keys), worst))
    check(all(point.interpolation == 'CONSTANT' for point in fcurve_of(holder, 'Hit · count').keyframe_points), 'Hit · count steps')
    count = keys_of(channels['Hit · count'])
    hit = int(round(count[count[:, 1] >= 1][0, 0]))
    since = fcurve_of(holder, 'Hit · since')
    pulse = fcurve_of(holder, 'Hit · pulse')
    check(abs(since.evaluate(hit)) < 1e-6 and since.evaluate(hit - 1) > 1 / fps - 1e-3, 'Hit · since is 0 on the hit frame %d and more before' % hit)
    check(abs(since.evaluate(hit + 3) - 3 / fps) < 1e-4, 'Hit · since counts seconds after the hit')
    check(abs(pulse.evaluate(hit) - 1) < 1e-6 and pulse.evaluate(hit - 1) < 1e-6, 'Hit · pulse is 1 on the hit frame and 0 the frame before')

    # Reactions read since as they read the pulse before: a press of p*exp(-s/τ) is p times the pulse wherever it is on
    bar = bar_of(holder)
    scene.frame_set(hit)
    amount = bar.location.z
    worst = 0.0
    for frame in range(hit, hit + 8):
        scene.frame_set(frame)
        worst = max(worst, abs(bar.location.z - amount * holder['Hit · pulse']))
    check(abs(amount) > 1e-5 and worst < abs(amount) * 1e-4, 'the press follows the pulse exactly (%.3f mm, worst %.2e)' % (amount * 1000, worst))
    skin = next(child for child in holder.children if child.get('mm_skin'))
    scene.frame_set(hit + 2)
    check(abs(skin['Hit · since'] - holder['Hit · since']) < 1e-6 and skin['Hit · since'] > 0, 'the skin root carries a copy of Hit · since (%.3f)' % skin['Hit · since'])

    # Markers: Chorus from frame 270 to the Outro at 750, Outro to the end; Every Bar from the song's tempo
    chorus, outro = (round(marker['frame']) for marker in triggers['markers'])
    values = {}
    for frame in (chorus - 1, chorus, (chorus + outro) // 2, outro - 1, outro):
        scene.frame_set(frame)
        values[frame] = (scene['Marker · Chorus · on'], scene['Marker · Chorus · progress'], scene['Marker · Outro · on'])
    check(values[chorus - 1][0] == 0 and values[chorus][0] == 1 and values[outro - 1][0] == 1 and values[outro][0] == 0, 'Marker · Chorus · on is 1 from its frame to the Outro\'s')
    check(abs(values[(chorus + outro) // 2][1] - 0.5) < 0.01, 'Marker · Chorus · progress is half way between them (%.3f)' % values[(chorus + outro) // 2][1])
    check(values[outro][2] == 1 and values[outro - 1][2] == 0, 'Marker · Outro · on starts on its frame')
    check('Bar · count' in scene.keys(), 'a song with a tempo keys Every Bar')
    check([(marker.name, marker.frame) for marker in scene.timeline_markers] == [('Chorus', chorus), ('Outro', outro)], 'a timeline marker per Marker')

    # A second apply rewrites in place: the same objects, one timeline marker each, the person's marker kept
    scene.timeline_markers.new('Mine', frame=12)
    events = next(obj for obj in managed.all_objects if obj.get('mm_role') == 'events')
    pointers = (holder.as_pointer(), events.as_pointer(), scene.as_pointer())
    worker.handle('apply_scene', {'descriptionPath': '.cache/scene.json'})
    events_again = next(obj for obj in managed.all_objects if obj.get('mm_role') == 'events')
    check((holders[platform_id].as_pointer(), events_again.as_pointer(), bpy.context.scene.as_pointer()) == pointers, 'Trigger sources stay the same objects across syncs')
    check(sorted(marker.name for marker in scene.timeline_markers) == ['Chorus', 'Mine', 'Outro'], 'timeline markers are made again, the person\'s stays')
    mesh = events_again.data
    times = np.empty(len(mesh.vertices), dtype=np.float32)
    mesh.attributes['time'].data.foreach_get('value', times)
    check(len(mesh.vertices) == len(triggers['events']) and np.allclose(times, [event['time'] for event in triggers['events']], atol=1e-5),
          'the Events object has a point per struck note (%d) with its time' % len(mesh.vertices))
    check(all(name in mesh.attributes for name in ('pitch', 'velocity', 'marble', 'piece')), 'Events points carry pitch, velocity, marble and piece')
    check(events_again.hide_render, 'the Events object never renders')

    attribute_names_render()
    if FAILURES:
        raise SystemExit('%d trigger checks failed' % len(FAILURES))


def attribute_names_render():
    """An Attribute node reads `Hit · since` from its object and `Marker · Probe · on` from the Scene by these names"""
    probe = bpy.data.scenes.new('Probe')
    probe.render.engine = 'BLENDER_EEVEE'
    probe.render.resolution_x = probe.render.resolution_y = 16
    probe.eevee.taa_render_samples = 1
    probe['Marker · Probe · on'] = 1.0
    camera = bpy.data.objects.new('Probe camera', bpy.data.cameras.new('Probe camera'))
    camera.data.type = 'ORTHO'
    camera.location = (0, 0, 5)
    probe.collection.objects.link(camera)
    probe.camera = camera
    results = []
    for kind, name, owner_value in (('OBJECT', 'Hit · since', 0.5), ('VIEW_LAYER', 'Marker · Probe · on', None)):
        bpy.ops.mesh.primitive_plane_add(size=10)
        plane = bpy.context.active_object
        for collection in plane.users_collection:
            collection.objects.unlink(plane)
        probe.collection.objects.link(plane)
        if owner_value is not None:
            plane[name] = owner_value
        material = bpy.data.materials.new('Probe ' + kind)
        material.use_nodes = True
        nodes, links = material.node_tree.nodes, material.node_tree.links
        nodes.clear()
        attribute = nodes.new('ShaderNodeAttribute')
        attribute.attribute_type = kind
        attribute.attribute_name = name
        emission = nodes.new('ShaderNodeEmission')
        output = nodes.new('ShaderNodeOutputMaterial')
        links.new(attribute.outputs['Fac'], emission.inputs['Strength'])
        links.new(emission.outputs['Emission'], output.inputs['Surface'])
        plane.data.materials.append(material)
        out = Path(tempfile.mkdtemp()) / 'probe.png'
        probe.render.filepath = str(out)
        bpy.ops.render.render(write_still=True, scene=probe.name)
        image = bpy.data.images.load(str(out))
        pixels = np.empty(len(image.pixels), dtype=np.float32)
        image.pixels.foreach_get(pixels)
        results.append(float(np.median(pixels.reshape(-1, 4)[:, 0])))
        bpy.data.objects.remove(plane)
    check(results[0] > 0.2, 'an Attribute node of type Object reads Hit · since (%.2f)' % results[0])
    check(results[1] > 0.4, 'an Attribute node of type View Layer reads Marker · Probe · on from the Scene (%.2f)' % results[1])


if __name__ == '__main__':
    main()
