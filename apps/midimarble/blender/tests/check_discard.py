"""A film job that ends without a film leaves no frames, scene copy or half-written film in the package, only its log
and result: canceled, failed, and a render process that died. Renders nothing; runs in seconds.

    Blender --background --factory-startup --python-exit-code 1 --python blender/tests/check_discard.py
"""

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mm_worker import render  # noqa: E402


def job_with_work(root, job_id, keep_frames=False):
    job_dir = root / render.JOB_FOLDER / job_id
    (job_dir / 'frames').mkdir(parents=True)
    (job_dir / 'frames' / '00000.png').write_bytes(b'png')
    (job_dir / 'scene.blend').write_bytes(b'blend')
    (job_dir / 'render.log').write_text('log')
    output = root / 'renders' / 'Film.mp4'
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_name('Film.partial.mp4')
    partial.write_bytes(b'half')
    job = {'id': job_id, 'output': str(output), 'keepFrames': keep_frames}
    (job_dir / 'job.json').write_text(json.dumps(job))
    return job, job_dir, partial


def main():
    failures = []

    def check(condition, message):
        print(('ok   ' if condition else 'FAIL ') + message)
        if not condition:
            failures.append(message)

    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        (root / '.bridge' / 'outbox').mkdir(parents=True)

        job, job_dir, partial = job_with_work(root, 'canceled')
        render.discard_work(job, job_dir)
        check(not (job_dir / 'frames').exists() and not (job_dir / 'scene.blend').exists(), 'a canceled job drops its frames and scene copy')
        check(not partial.exists(), 'a canceled job drops its half-written film')
        check((job_dir / 'render.log').is_file(), 'a canceled job keeps its log')

        job, job_dir, partial = job_with_work(root, 'kept', keep_frames=True)
        render.discard_work(job, job_dir)
        check((job_dir / 'frames').is_dir(), 'keepFrames keeps the frames for a look')
        partial.unlink()

        _, job_dir, partial = job_with_work(root, 'died')
        render.finish_orphan(root, 'died')
        check(not (job_dir / 'frames').exists() and not partial.exists(), 'a render process that died leaves nothing large behind')
        check((job_dir / 'result.json').is_file(), 'a render process that died still answers the host')

    if failures:
        raise SystemExit('%d check(s) failed' % len(failures))


main()
