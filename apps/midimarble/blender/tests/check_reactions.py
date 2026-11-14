"""The reactions, on the exported Jingle Bells package (two marbles, the Markers Chorus and Outro) with a few added to its
description: On Hit's Light Up and Flash on platforms, a library skin's glow part under Light Up, and Squash on the
marbles, a Ring that pulses, a Burst and a Color Wash. Each one's value at frames around a hit; a Light Up holds until
its Marker, or to the end, on a library skin's glow part as on a built-in skin; bodies sharing a mesh light on their own; a Burst shows only after its accents; every driver is a simple expression; and taking the reactions
away leaves nothing of them.

Part of `blender:check`, after `tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30`.

Run: Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_reactions.py
"""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker import decor_effects, skins, themes  # noqa: E402
from mm_worker.ops import Worker  # noqa: E402
from mm_worker.util import MANAGED_COLLECTION  # noqa: E402

PACKAGE = Path(__file__).resolve().parents[2] / '.local' / 'preview' / 'package'
FAILURES = []
GLOW, FADE_IN = 0.8, 0.2
FLASH, FLASH_DECAY = 0.5, 0.1
SQUASH = 0.3
PULSE, EVERY, COUNT = 0.5, 4, 12
WASH = {'color': '#ff4f9a', 'intensity': 1.0, 'fade': 0.5}


def check(condition, message):
    print(('ok   ' if condition else 'FAIL ') + message)
    if not condition:
        FAILURES.append(message)


def hit_frames(triggers, mm_id):
    channels = next(item for item in triggers['holders'] if item['id'] == mm_id)['channels']
    count = np.asarray(next(c for c in channels if c['name'] == 'Hit · count')['keys'], dtype=np.float64).reshape(-1, 2)
    frames = []
    for frame, value in count:
        if value >= 1 and (not frames or value > len(frames)):
            frames.append(int(round(frame)))
    return frames


def lit_part(managed, holder):
    """The object of a platform's skin that lights up"""
    return next(obj for obj in managed.all_objects if obj.get('mm_lit_driver') and (obj.parent == holder or (obj.parent and obj.parent.parent == holder)))


def write_glow_asset(folder):
    """A library skin for platforms: a dark bar with a gold inlay, `MM_REACT_Inlay`, that glows"""
    folder.mkdir(parents=True, exist_ok=True)
    collection = bpy.data.collections.new('MM_ASSET')
    made = []
    for name, color, (low, high), reaction in (('Bar', (0.02, 0.02, 0.02, 1.0), (-0.008, 0.0), None),
                                               ('MM_REACT_Inlay', (0.8, 0.6, 0.2, 1.0), (0.0, 0.001), 'glow')):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([(x, y, z) for x in (-0.03, 0.03) for y in (-0.01, 0.01) for z in (low, high)], [],
                         [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        material = bpy.data.materials.new('Test ' + name)
        material.use_nodes = True
        themes._set(themes._principled(material), 'Base Color', color)
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        if reaction:
            obj['mm_reaction'] = reaction
        collection.objects.link(obj)
        made.append(obj)
    bpy.data.libraries.write(str(folder / 'asset.blend'), {collection}, fake_user=True)
    (folder / 'manifest.json').write_text(json.dumps({
        '$schema': 'marble-asset@1', 'id': 'test-glow', 'label': 'Test glow', 'role': 'skin', 'pieceType': 'platform',
        'fittedParams': {'length': 0.06}, 'reactions': [{'part': 'MM_REACT_Inlay', 'kind': 'glow'}]}))
    for obj in made:
        material, mesh = obj.data.materials[0], obj.data
        bpy.data.objects.remove(obj)
        bpy.data.meshes.remove(mesh)
        bpy.data.materials.remove(material)
    bpy.data.collections.remove(collection)


def spark_count(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    count = len(mesh.polygons)
    evaluated.to_mesh_clear()
    return count


def main():
    path = PACKAGE / '.cache' / 'scene.json'
    if not path.is_file():
        raise SystemExit('Run `tsx scripts/export-blender-fixture.ts jingle-bells .local/preview/package studio 30` first')
    description = json.loads(path.read_text())
    triggers = description['triggers']
    fps = description['fps']
    markers = {marker['name']: marker['frame'] for marker in triggers['markers']}
    chorus, outro = markers['Chorus'], markers['Outro']
    struck = [piece for piece in description['pieces'] if piece['type'] == 'platform' and piece['hitTimes']]
    early = next(piece for piece in struck if piece['hitTimes'][0] * fps < chorus - fps and len(piece['hitTimes']) == 1)
    flashing = next(piece for piece in struck if piece is not early)
    # A platform wearing a library skin whose glow part takes the Light Up: one of a size no other struck platform has,
    # so the platforms that share a mesh below stay as they are
    sizes = [json.dumps(piece['params'], sort_keys=True) for piece in struck]
    library = next(piece for piece in struck if piece not in (early, flashing) and len(piece['hitTimes']) == 1 and piece['hitTimes'][0] * fps < chorus - fps
                   and sizes.count(json.dumps(piece['params'], sort_keys=True)) == 1)
    marble = description['marbles'][0]
    # Two Markers set on notes after the Outro, as M with the playhead on a note does: one on the hit's frame, and one a
    # frame after its hit, as a hit on the 1/30 grid and a Marker on the film's frame can land
    late = sorted((piece for piece in struck if len(piece['hitTimes']) == 1 and piece['hitTimes'][0] * fps > outro + fps and piece is not flashing), key=lambda piece: piece['hitTimes'][0])
    on_marker, by_marker = late[0], next(piece for piece in late if piece['hitTimes'][0] > late[0]['hitTimes'][0] + 1)
    last = round(description['duration'] * fps)
    for name, frame in (('On Note', hit_frames(triggers, on_marker['id'])[0]), ('By Note', hit_frames(triggers, by_marker['id'])[0] + 1)):
        triggers['markers'].append({'name': name, 'frame': frame})
        triggers['scene'].append({'name': 'Marker · %s · since' % name, 'interpolation': 'linear', 'keys': [0, 1000, frame - 0.02, 1000, frame, 0, last, (last - frame) / fps]})
    events = [event for event in triggers['events'] if event['marble'] == 0]
    accents = events[::EVERY]

    description['themeParts'] = {'platform': {'onHit': 'lightUp', 'glowFrom': 'marble', 'hitStrength': GLOW, 'hitFadeIn': FADE_IN, 'litUntil': 'marker'},
                                 'marble': {'onHit': 'squash', 'hitStrength': SQUASH}}
    flashing['skin'] = {'onHit': 'glow', 'hitStrength': FLASH, 'hitDecay': FLASH_DECAY}
    write_glow_asset(PACKAGE / 'assets' / 'test-glow')
    library['skin'] = {'assetId': 'test-glow'}
    library['assetPath'] = 'assets/test-glow/asset.blend'
    base = {'position': {'x': 0.0, 'y': 0.0}, 'scale': 1.0, 'rotation': 0.0}
    description['decor'] = [
        {**base, 'id': 'decor:ring', 'name': 'Ring', 'item': 'ring', 'follows': {'kind': 'marble', 'id': marble['id']},
         'pulse': {'amount': PULSE, 'decay': 0.25, 'holder': marble['id'], 'trigger': 'Hit · since'}},
        {**base, 'id': 'decor:burst', 'name': 'Burst', 'item': 'burst',
         'burst': {'count': COUNT, 'size': 1.0, 'decay': 0.4, 'events': [{'time': event['time'], 'x': event['x'], 'y': event['y'], 'marble': 0, 'color': '#2f62c4'} for event in accents]}},
        {**base, 'id': 'decor:wash', 'name': 'Color Wash', 'item': 'color-wash', 'wash': WASH, 'in': chorus / fps, 'out': outro / fps},
    ]
    (PACKAGE / '.cache' / 'scene-reactions.json').write_text(json.dumps(description))

    bpy.ops.wm.read_homefile(use_empty=True)
    worker = Worker(PACKAGE)
    report = worker.handle('apply_scene', {'descriptionPath': '.cache/scene-reactions.json'})
    scene = bpy.context.scene
    managed = bpy.data.collections[MANAGED_COLLECTION]
    holders = {obj['mm_id']: obj for obj in managed.all_objects if obj.get('mm_role') in ('piece', 'marble')}
    decor = {obj['mm_id']: obj for obj in managed.all_objects if obj.get('mm_role') == 'decor'}
    check(report['decor']['problems'] == {}, 'the reacting Decor applies: %s' % report['decor']['problems'])
    drivers = [fcurve.driver for obj in managed.all_objects if obj.animation_data for fcurve in obj.animation_data.drivers]
    check(drivers and all(driver.is_simple_expression for driver in drivers), '%d drivers with the reactions, all simple expressions' % len(drivers))

    # Light Up: dark before the hit, up over Fade In, held, and out at the next Marker
    hit = hit_frames(triggers, early['id'])[0]
    part = lit_part(managed, holders[early['id']])
    values = {}
    for name, frame in (('before', hit - 1), ('half', hit + round(FADE_IN * fps / 2)), ('held', hit + round(FADE_IN * fps) + 3), ('last', chorus - 1), ('marker', chorus + 1)):
        scene.frame_set(frame)
        values[name] = part['mm_lit']
    check(values['before'] == 0 and abs(values['half'] - GLOW / 2) < 0.05, 'a Light Up is dark before its hit and half lit half way through Fade In (%.2f)' % values['half'])
    check(abs(values['held'] - GLOW) < 1e-4 and abs(values['last'] - GLOW) < 1e-4, 'it holds its Glow until the Marker (%.2f)' % values['last'])
    check(values['marker'] == 0, 'Until: Next Marker puts it out at the Marker (%.2f)' % values['marker'])
    # A piece struck on a Marker's frame, or a frame before it, belongs to the section the Marker starts
    for piece, words in ((on_marker, 'on a Marker\'s frame'), (by_marker, 'a frame before a Marker')):
        struck_at = hit_frames(triggers, piece['id'])[0]
        scene.frame_set(struck_at + round(FADE_IN * fps) + 3)
        lit = lit_part(managed, holders[piece['id']])['mm_lit']
        check(abs(lit - GLOW) < 1e-4, 'a piece struck %s lights up and holds (%.2f)' % (words, lit))
    check(part['mm_lit_tint'] == 1.0 and max(part['mm_lit_color']) > 0, 'Glow Color: Marble gives the object its marble\'s color')
    material = next(slot.material for slot in part.material_slots if slot.material)
    check(material.name.endswith(' lit'), 'its material reads the object\'s mm_lit (%s)' % material.name)
    # A lit piece changes color: light added to its own color bleaches it on a pale wall
    principled = themes._principled(material)
    check(principled.inputs['Base Color'].is_linked and principled.inputs['Emission Color'].is_linked, 'lit, it turns to its light\'s color and gives it off')
    settings = themes.theme_settings(description['theme'])
    shine = settings['reactions']['shine'] * 2 ** -settings.get('exposure', 0.0)
    check(shine > 0 and abs(part['mm_lit_gain'] - shine) < 1e-3, 'it gives off the theme\'s shine at the film\'s exposure (%.2f)' % part['mm_lit_gain'])

    # A library skin's glow part lights up as a built-in skin's part does, and holds until the Marker
    holder = holders[library['id']]
    inlay = next(obj for obj in managed.all_objects if obj.get('mm_asset_part') == 'MM_REACT_Inlay' and obj.parent and obj.parent.parent and obj.parent.parent.parent == holder)
    hit = hit_frames(triggers, library['id'])[0]
    values = {}
    for name, frame in (('before', hit - 1), ('held', hit + round(FADE_IN * fps) + 3), ('last', chorus - 1), ('marker', chorus + 1)):
        scene.frame_set(frame)
        values[name] = (inlay.get('mm_lit', 0.0), inlay.get('mm_flash', 0.0))
    check(values['before'][0] == 0 and abs(values['held'][0] - GLOW) < 1e-4 and abs(values['last'][0] - GLOW) < 1e-4 and values['marker'][0] == 0,
          'a library skin\'s glow part under Light Up is dark before its hit, holds its Glow until the Marker (%.2f) and goes out at it' % values['last'][0])
    check(all(flash == 0 for _, flash in values.values()), 'and never flashes through mm_flash')
    check(all(slot.link == 'OBJECT' and slot.material.name.endswith(' lit') for slot in inlay.material_slots), 'it wears its own lit material: %s' % [slot.material.name for slot in inlay.material_slots])

    # Bodies that share a mesh and its materials light on their own
    by_mesh = {}
    for piece in struck:
        if piece not in (flashing, library):
            by_mesh.setdefault(lit_part(managed, holders[piece['id']]).data.name, []).append(piece)
    first, last = next((group[0], group[-1]) for group in by_mesh.values() if group[-1]['hitTimes'][0] - group[0]['hitTimes'][0] > 1 and group[-1]['hitTimes'][0] * fps < chorus)
    scene.frame_set(round(first['hitTimes'][0] * fps + FADE_IN * fps) + 3)
    lit, dark = lit_part(managed, holders[first['id']]), lit_part(managed, holders[last['id']])
    check(lit.data == dark.data and lit['mm_lit'] > 0 and dark['mm_lit'] == 0, 'of two platforms sharing a mesh and its materials the struck one is lit and the other dark (%d of %d meshes shared)'
          % (sum(len(group) > 1 for group in by_mesh.values()), len(by_mesh)))

    # Flash: its Strength at the hit, gone after its Decay. It lights through `mm_lit` like a Light Up, so the piece
    # changes color for the flash instead of bleaching, and its own `mm_flash` stays dark
    hit = hit_frames(triggers, flashing['id'])[0]
    flash = lit_part(managed, holders[flashing['id']])
    scene.frame_set(hit)
    at_hit = flash['mm_lit']
    scene.frame_set(hit + round(FLASH_DECAY * fps))
    check(abs(at_hit - skins.FLASH_GLOW * FLASH) < 1e-3 and flash['mm_lit'] < at_hit * 0.01, 'a Flash has its Strength at the hit (%.2f) and is gone after its Decay (%.4f)' % (at_hit, flash['mm_lit']))
    scene.frame_set(hit)
    check(flash.get('mm_flash', 0.0) == 0, 'its own flash stays dark')

    # Squash: the marble is flatter at a hit by its Strength, upright whatever its roll, and round again later
    marble_holder = holders[marble['id']]
    skin = next(child for child in marble_holder.children if child.get('mm_skin'))
    hits = hit_frames(triggers, marble['id'])
    quiet = next(frame for index, frame in enumerate(hits) if index + 1 < len(hits) and hits[index + 1] - frame > fps * 0.6)

    def height():
        depsgraph = bpy.context.evaluated_depsgraph_get()
        evaluated = skin.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        zs = [(evaluated.matrix_world @ vertex.co).z for vertex in mesh.vertices]
        evaluated.to_mesh_clear()
        return max(zs) - min(zs)

    scene.frame_set(quiet)
    squashed = height() / (2 * marble['radius'])
    scene.frame_set(quiet + round(fps * 0.5))
    check(abs(squashed - (1 - SQUASH)) < 0.03 and abs(height() / (2 * marble['radius']) - 1) < 0.02, 'a marble is %.0f %% of its height at a hit and round half a second later' % (squashed * 100))

    # Pulse: the Ring swells on its marble's hits
    ring = decor['decor:ring']
    scene.frame_set(quiet)
    swollen = ring.delta_scale[0]
    scene.frame_set(hits[0] - 1)
    check(abs(swollen - (1 + PULSE)) < 1e-3 and abs(ring.delta_scale[0] - 1) < 1e-6, 'a Pulse swells its item by its Amount on a hit (%.2f) and not before the first' % swollen)

    # Burst: sparks only after an accent, never between
    burst = decor['decor:burst']
    check(len(burst.data.vertices) == len(accents) * COUNT, 'a Burst holds %d sparks for %d accents of %d hits' % (len(burst.data.vertices), len(accents), len(events)))
    # Sparks a fifth to half a marble's radius read on a phone; smaller ones were specks
    sizes = np.zeros(len(burst.data.vertices), dtype=np.float32)
    burst.data.attributes['mm_size'].data.foreach_get('value', sizes)
    check(sizes.min() > 0.2 * marble['radius'] and sizes.max() <= 0.5 * marble['radius'], 'a spark is %.0f to %.0f %% of its marble\'s radius' % (sizes.min() / marble['radius'] * 100, sizes.max() / marble['radius'] * 100))
    accent = round(accents[1]['time'] * fps)
    plain = round(events[2]['time'] * fps)
    scene.frame_set(accent + 2)
    flying = spark_count(burst)
    gaps = [frame for frame in range(accent, round(accents[2]['time'] * fps)) if all(abs(frame - round(item['time'] * fps)) > 0.4 * fps + 1 or frame < round(item['time'] * fps) for item in accents)]
    scene.frame_set(gaps[0] if gaps else plain + 2)
    check(flying > 0 and spark_count(burst) == 0, 'its sparks fly after an accent (%d faces) and none show once they are spent' % flying)
    scene.frame_set(plain + 2)
    near = [item for item in accents if 0 <= plain + 2 - round(item['time'] * fps) <= 0.4 * fps]
    check(bool(near) or spark_count(burst) == 0, 'a hit that is no accent throws none')

    # Color Wash: off before its In, up over its Fade, off at its Out
    wash = decor['decor:wash'].data
    energy = {}
    for name, frame in (('before', chorus - 1), ('up', chorus + round(WASH['fade'] * fps) + 1), ('out', outro + 1)):
        scene.frame_set(frame)
        energy[name] = wash.energy
    # Its strength makes up for the theme's exposure and wall, so it shows as much in Studio's low exposure as in Pegboard
    full = decor_effects.WASH_STRENGTH * WASH['intensity'] * 2 ** -settings.get('exposure', 0.0) * settings.get('wash', 1.0)
    check(energy['before'] == 0 and abs(energy['up'] - full) < 1e-3 and energy['out'] == 0, 'a Color Wash is off before its In, on after its Fade (%.2f) and off after its Out' % energy['up'])
    check(not wash.use_shadow, 'it casts no shadow')

    # Without the reactions nothing of them stays
    del description['themeParts']
    flashing['skin'] = None
    library['skin'], library['assetPath'] = None, None
    description['decor'] = [{key: value for key, value in description['decor'][0].items() if key != 'pulse'}]
    (PACKAGE / '.cache' / 'scene-reactions.json').write_text(json.dumps(description))
    worker.handle('apply_scene', {'descriptionPath': '.cache/scene-reactions.json'})
    left = [obj.name for obj in managed.all_objects if obj.get('mm_lit_driver') or (obj.type == 'MESH' and obj.modifiers.get(skins.SQUASH_MODIFIER))]
    ring = next(obj for obj in managed.all_objects if obj.get('mm_id') == 'decor:ring')
    check(not left and tuple(ring.delta_scale) == (1.0, 1.0, 1.0) and not (ring.animation_data and ring.animation_data.drivers), 'taking the reactions away leaves no Light Up, Squash or Pulse: %s' % left[:3])
    check(not any(obj.get('mm_id') in ('decor:burst', 'decor:wash') for obj in managed.all_objects), 'and no Burst or Color Wash')

    if FAILURES:
        raise SystemExit('%d reaction checks failed' % len(FAILURES))
    print('Reactions OK')


if __name__ == '__main__':
    main()
