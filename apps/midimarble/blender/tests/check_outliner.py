"""The Outliner reads like the app's Layers: MidiMarble holds Track, Marbles, Decor, Text, Camera and Studio in that order,
a Group's pieces or Decor in a collection of its name, Decor that moves with a body under it. Re-applying moves nothing
and keeps every object, so drivers and Triggers keep their sources. Edits made in Blender are still found by their
fingerprints wherever the object sits; what a person adds, in a layer's collection too, is Made in Blender and never
moved; a renamed collection is still the app's; a removed layer's edited work goes to Removed in MidiMarble.

Part of `blender:check`. Expects the package `blender:check` writes (`tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30`).

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_outliner.py
"""
import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker import decor, outliner  # noqa: E402
from mm_worker.ops import Worker  # noqa: E402
from mm_worker.util import DETACHED_COLLECTION, LAYER_COLLECTIONS, MANAGED_COLLECTION, OWNER, find_collection  # noqa: E402

PACKAGE = Path(__file__).resolve().parents[2] / '.local' / 'preview' / 'package'
VARIANT = '.cache/outliner-check.json'
summary = []


def check(condition, message):
    if not condition:
        raise AssertionError(message)
    summary.append('ok  ' + message)


def apply(worker, description):
    (PACKAGE / VARIANT).write_text(json.dumps(description))
    return worker.handle('apply_scene', {'descriptionPath': VARIANT})


def by_id(role):
    return {obj.get('mm_id', obj.name): obj for obj in find_collection(MANAGED_COLLECTION).all_objects if obj.get('mm_role') == role and obj.get('mm_owner') == OWNER}


def home(obj):
    """The one app collection under MidiMarble the object sits in"""
    collections = [collection for collection in obj.users_collection if collection.get(OWNER)]
    return collections[0].name if len(collections) == 1 else [collection.name for collection in collections]


def drivers_sources():
    sources = []
    for obj in bpy.data.objects:
        for fcurve in (obj.animation_data.drivers if obj.animation_data else []):
            for variable in fcurve.driver.variables:
                sources.extend(target.id for target in variable.targets)
    return sources


def main():
    source = PACKAGE / '.cache' / 'scene.json'
    if not source.is_file():
        raise SystemExit('Run `tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30` first')
    description = json.loads(source.read_text())
    platforms = [piece['id'] for piece in description['pieces'] if piece['type'] == 'platform']
    marble_id = description['marbles'][0]['id']
    on_piece, on_marble = description['decor'][1], description['decor'][2]
    on_piece['follows'] = {'kind': 'piece', 'id': platforms[0]}
    on_marble['follows'] = {'kind': 'marble', 'id': marble_id}
    scatter = next(group for group in description['groups'] if group['name'] == 'Scatter')
    description['groups'].append({'id': 'zigzag', 'name': 'Zigzag 1', 'members': platforms[:3]})
    description['wallTexts'] = [{'id': 'decor:hello', 'text': 'Hello', 'font': 'Bfont Regular', 'size': 0.03, 'color': '#ffffff', 'position': {'x': 0.0, 'y': 0.5}, 'angle': 0.0}]

    bpy.ops.wm.read_homefile(use_empty=True)
    worker = Worker(PACKAGE)
    report = apply(worker, description)
    scene = bpy.context.scene
    root = find_collection(MANAGED_COLLECTION)

    # The tree
    check(root is not None and root.name in scene.collection.children, 'MidiMarble sits in the Scene Collection')
    check([child.name for child in root.children] == list(LAYER_COLLECTIONS), 'its layers in Layers\' order: %s' % [child.name for child in root.children])
    check(not root.objects, 'nothing sits in MidiMarble itself: %s' % [obj.name for obj in root.objects])
    check(all(collection.color_tag != 'NONE' for collection in (root, *root.children)), 'a color tag marks each as the app\'s')
    pieces, marbles, decors = by_id('piece'), by_id('marble'), by_id('decor')
    zigzag = bpy.data.collections.get('Zigzag 1')
    check(zigzag is not None and zigzag.name in root.children['Track'].children, 'a Group of pieces is a collection in Track')
    check(all(home(pieces[piece_id]) == 'Zigzag 1' for piece_id in platforms[1:3]), 'its pieces sit in it')
    check(home(pieces[platforms[0]]) == 'Zigzag 1' and all(home(child) == 'Zigzag 1' for child in pieces[platforms[0]].children_recursive),
          'a piece\'s skin and the Decor that moves with it sit in its collection')
    check(decors[on_piece['id']].parent is pieces[platforms[0]], 'Decor that moves with a piece is its child, one level under it')
    check(all(home(pieces[piece_id]) == 'Track' for piece_id in platforms[3:6]), 'pieces of no Group sit in Track')
    check(all(home(holder) == 'Marbles' for holder in marbles.values()), 'marbles sit in Marbles')
    check(home(decors[on_marble['id']]) == 'Marbles', 'Decor that moves with a marble sits beside it in Marbles')
    check(home(next(iter(by_id('events').values()))) == 'Marbles', 'Struck Notes sits in Marbles')
    scattered = [decors[member] for member in scatter['members'] if member not in (on_piece['id'], on_marble['id'])]
    check(all(home(obj) == 'Scatter' for obj in scattered) and bpy.data.collections['Scatter'].name in root.children['Decor'].children,
          'a Scatter\'s items sit in its collection in Decor')
    particles = next(obj for obj in decors.values() if obj.name == 'Particles')
    check(home(particles) == 'Camera' and home(scene.camera) == 'Camera' and particles.parent is scene.camera, 'the camera and what hangs from it sit in Camera')
    check(home(by_id('text')['decor:hello']) == 'Text', 'Text on the wall sits in Text')
    check({home(obj) for obj in by_id('studio.wall').values()} == {'Studio'} and home(bpy.data.objects['Key Light']) == 'Studio', 'the wall and lights sit in Studio')
    tagged = [obj for obj in root.all_objects if obj.get('mm_owner') == OWNER]
    check(all(isinstance(home(obj), str) for obj in tagged), 'every app object sits in exactly one of the app\'s collections')

    # Applying again keeps every object where it is
    pointers = {obj.name: obj.as_pointer() for obj in tagged}
    sources = drivers_sources()
    report = apply(worker, description)
    check(report['outliner'] == 0, 'applying again moves nothing')
    check({obj.name: obj.as_pointer() for obj in root.all_objects if obj.get('mm_owner') == OWNER} == pointers, 'and keeps every object')
    check(sources and drivers_sources() == sources and all(item is not None for item in sources), '%d driver sources stay the same objects' % len(sources))

    # Edits are found wherever the object sits
    edited = pieces[platforms[1]]
    edited.lock_location = (False, False, False)
    edited.location.x += 0.01
    skin = pieces[platforms[3]].children[0]
    skin.data.materials[0] = bpy.data.materials.new('Person paint')
    moved_decor = scattered[0]
    moved_decor.location.x += 0.02
    report = apply(worker, description)
    check(platforms[1] in report['skipped'] and home(edited) == 'Zigzag 1', 'a piece moved in Blender keeps its edit and its Group\'s collection')
    check(report['skins'].get(platforms[3]) == 'edited' and skin.data.materials[0].name == 'Person paint', 'a skin edited in Blender is found by its fingerprint')
    check(moved_decor['mm_id'] in report['decor']['skipped'] and home(moved_decor) == 'Scatter', 'Decor moved in Blender is left alone where it is')

    # What a person adds is theirs, in a layer too
    in_decor = bpy.data.objects.new('My Bauble', bpy.data.meshes.new('My Bauble'))
    root.children['Decor'].objects.link(in_decor)
    loose = bpy.data.objects.new('My Lamp Post', bpy.data.meshes.new('My Lamp Post'))
    scene.collection.objects.link(loose)
    for mesh in (in_decor.data, loose.data):
        mesh.from_pydata([(0, 0, 0), (0.01, 0, 0), (0, 0, 0.01)], [], [(0, 1, 2)])
    report = apply(worker, description)
    made = [item['name'] for item in decor.report_user_objects(scene)]
    check(made == ['My Bauble', 'My Lamp Post'], 'objects a person adds are Made in Blender, in Decor too: %s' % made)
    check(home(in_decor) == 'Decor' and loose.name in scene.collection.objects, 'and stay where they were put')

    # A renamed collection is still the app's; a Group the project no longer has goes; removed edited work is kept
    root.children['Decor'].name = 'Ornaments'
    description['groups'] = [group for group in description['groups'] if group['id'] != 'zigzag']
    description['decor'] = [entry for entry in description['decor'] if entry['id'] != moved_decor['mm_id']]
    report = apply(worker, description)
    check([child.name for child in root.children] == ['Track', 'Marbles', 'Ornaments', 'Text', 'Camera', 'Studio'], 'a layer a person renamed stays the app\'s, with no second Decor')
    check(bpy.data.collections.get('Zigzag 1') is None and home(pieces[platforms[2]]) == 'Track', 'a Group gone, its collection goes and its pieces sit in Track')
    check(platforms[1] in report['skipped'] and home(edited) == 'Track', 'a piece edited in Blender keeps its edit when it moves to Track')
    removed = find_collection(DETACHED_COLLECTION)
    check(removed is not None and removed.name in scene.collection.children and removed.hide_render and moved_decor.name in removed.objects,
          'edited Decor whose layer goes moves to Removed in MidiMarble, hidden, beside MidiMarble')
    check(outliner.arrange(description['groups']) == 0, 'the layout holds')

    print('\n'.join(summary))
    print('Outliner check passed: %d checks' % len(summary))


main()
