"""Triggers for a scene description written by hand in a check: a holder's `Hit · pulse`, `Hit · since` and `Hit · count`
from its hit times, keyed the way the app keys them (`src/modules/scene/triggers.ts`). `check_triggers.py` checks the
app's own keys on an exported package."""
import math

HIT_DECAY = 0.25
HIT_TAU = HIT_DECAY / 5
NEVER = 1000.0
JUMP = 0.02


def contact_frames(times, fps):
    grid = 1 / 30 if fps >= 30 and abs(fps / 30 - round(fps / 30)) < 1e-6 else 1 / fps
    return sorted({round(round(time / grid) * grid * fps, 5) for time in times})


def hit_channels(times, fps, duration):
    frames = contact_frames(times, fps)
    if not frames:
        return [{'name': 'Hit · since', 'interpolation': 'linear', 'keys': [0, NEVER]}]
    pulse_frames = set()
    for frame in frames:
        pulse_frames.update({frame, math.floor(frame - 1e-4)})
        pulse_frames.update(range(math.ceil(frame + 1e-4), math.ceil(frame + HIT_DECAY * fps) + 1))
    pulse = []
    for frame in sorted(pulse_frames):
        last = max((item for item in frames if item <= frame + 1e-6), default=None)
        elapsed = math.inf if last is None else (frame - last) / fps
        pulse += [frame, math.exp(-elapsed / HIT_TAU) if elapsed < HIT_DECAY else 0.0]
    since = [0, NEVER, frames[0] - JUMP, NEVER] if frames[0] > 0 else []
    for index, frame in enumerate(frames):
        since += [frame, 0.0]
        if index + 1 < len(frames):
            since += [frames[index + 1] - JUMP, (frames[index + 1] - JUMP - frame) / fps]
    end = duration * fps
    if end > frames[-1]:
        since += [end, (end - frames[-1]) / fps]
    count = ([0, 0] if frames[0] > 0 else []) + [value for index, frame in enumerate(frames) for value in (frame, index + 1)]
    return [
        {'name': 'Hit · pulse', 'interpolation': 'linear', 'keys': pulse},
        {'name': 'Hit · since', 'interpolation': 'linear', 'keys': since},
        {'name': 'Hit · count', 'interpolation': 'constant', 'keys': count},
    ]


def triggers_for(pieces, fps, duration):
    """The description's `triggers`: a music piece reacts to its hits, scenery to its contacts"""
    def times(piece):
        musical = piece.get('musical', piece.get('type', 'platform') == 'platform')
        return piece.get('hitTimes' if musical else 'contactTimes') or []

    holders = [{'id': piece['id'], 'channels': hit_channels(times(piece), fps, duration)} for piece in pieces]
    return {'holders': holders, 'scene': [], 'markers': [], 'events': []}
