"""Film rendering in a separate Blender process.

`render_film` saves a copy of the live scene into `renders/.jobs/<jobId>/scene.blend` and starts a background
Blender on it with `blender/render_job.py`, then answers right away with the job ID, so the live worker stays
responsive. The job renders frames to PNG (JPEG for drafts), writes progress to
`.bridge/outbox/<jobId>.progress.json`, muxes the frames and the soundtrack WAV into an MP4 (H.264 + AAC) with
FFmpeg, and finishes with the usual response envelope
in `.bridge/outbox/<jobId>.json`. Without an FFmpeg binary it encodes with Blender's own FFmpeg through the
sequencer instead.

`cancel` writes a cancel flag and interrupts the render in progress with SIGINT, which background Blender takes as
a break: Eevee and Cycles stop at the next sample, an animation render before its next frame. The job then sees the
flag, drops its work and answers CANCELED, in well under a second; a job still running after
`CANCEL_GRACE_SECONDS` is stopped. The live worker notices jobs that exit without an answer and reports them as failed.

Frames are rendered by time, not by frame number: output frame i shows time i / preset fps, so 30 and 60 fps
presets work regardless of the frame rate the keyframes were written at. `from` and `to` render a stretch of the film,
the frames the whole film shows there, with screen titles timed from its first frame; the app cuts the soundtrack to it.

Both presets render the film's look with Eevee: lights, shadows, glow, Bloom, transparency, mist and reactions. Draft
differs only in size and samples, 720p at 8 samples like the background preview frames, so it shows what Final will at
a quarter of its time or less; Final may ask for Cycles. Like every engine setting, they are applied only inside the
job process, so the saved scene keeps its own engine.

When every output frame falls on a whole scene frame, the job renders runs of `CHUNK_FRAMES` as one animation render,
which keeps Blender's render scene between frames: about a third off a Draft frame of a scene with many objects.
"""
import json
import math
import os
import re
import shutil
import signal
import subprocess
import tempfile
import time
from pathlib import Path

import bpy

from .preview import temporary
from .util import WorkerError, resolve_package_path, write_json_atomic

PRESETS = {
    # Draft always renders with Eevee at the background preview frames' samples. Its frames go through JPEG, which
    # writes in a twentieth of PNG's time.
    'draft': {'short': 720, 'fps': 30, 'engine': 'eevee', 'eevee': 8, 'frames': 'jpg', 'x264': 'veryfast', 'crf': 23},
    'final': {'short': 1080, 'fps': 30, 'eevee': 32, 'cycles': 64, 'x264': 'medium', 'crf': 18},
}
# Output frames per animation render, which keeps Blender's render scene between them. `cancel` interrupts a run, so
# its length doesn't hold a cancel up.
CHUNK_FRAMES = 8
JOB_ID = re.compile(r'[A-Za-z0-9_-]{1,100}')
JOB_FOLDER = 'renders/.jobs'
CANCELED = {'code': 'CANCELED', 'message': 'The render was canceled'}
# Seconds a canceled job has to stop on its own once its render is interrupted, and a stopped one to exit after SIGTERM
CANCEL_GRACE_SECONDS = 2.0
STOP_SECONDS = 2.0
# At 192k FFmpeg's AAC overshoots a loud soundtrack's true peak by about 0.8 dB; from 256k by about 0.1 dB
AUDIO_BITRATE = '256k'
FFMPEG_CANDIDATES = ('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg')
RENDER_JOB_SCRIPT = Path(__file__).resolve().parents[1] / 'render_job.py'
# Screen titles (caption, song name, end card) are drawn onto the encoded film, where depth of field cannot blur them, like the
# overlay titles of the reference films. The 3D copies stay for previews and for Blender's own encoder.
SCREEN_TITLE_FONTS = ('/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf',
                      '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/System/Library/Fonts/SFNS.ttf')
SCREEN_TITLE_FADE = 0.25
# Seconds the soundtrack fades out over at the film end, so a note still ringing is not cut off (the app's
# FILM_AUDIO_FADE).
FILM_AUDIO_FADE = 0.4
# Font size over letter height: the description's `size` is the letter height as a fraction of the frame height
SCREEN_TITLE_FONT_SCALE = 1.4
# Screen title styles the encoder burns in (`walltext.SCREEN_STYLES`)
SCREEN_TITLE_STYLES = ('caption', 'songName', 'endCard')
# Height of a screen title's center above the frame center, as a fraction of the half frame height
# (`walltext.SCREEN_HEIGHTS`)
SCREEN_TITLE_HEIGHTS = {'caption': 0.8, 'songName': 0.3, 'endCard': 0.0}
# A screen title without a plate gets a thin dark outline and a soft shadow below, so bold white letters keep their
# weight over a pale wall, like the reference's section titles: outline width and shadow offset over the font size
SCREEN_TITLE_OUTLINE = 1 / 18
SCREEN_TITLE_DROP = 1 / 14


# Live worker side


def start_render_film(worker, args):
    preset_name = args.get('preset', 'final')
    if preset_name not in PRESETS:
        raise WorkerError('INVALID_ARGS', 'preset must be draft or final')
    preset = PRESETS[preset_name]
    engine = args.get('engine') or 'eevee'
    if engine not in ('eevee', 'cycles'):
        raise WorkerError('INVALID_ARGS', 'engine must be eevee or cycles')
    # A preset with its own engine overrides the requested one
    engine = preset.get('engine', engine)
    output = resolve_package_path(worker.project_dir, args.get('outputPath') or 'renders/film-%s.mp4' % preset_name)
    if output.suffix.lower() != '.mp4':
        raise WorkerError('INVALID_ARGS', 'outputPath must end in .mp4')
    audio = None
    if args.get('audioPath'):
        audio = resolve_package_path(worker.project_dir, args['audioPath'])
        if not audio.is_file():
            raise WorkerError('NOT_FOUND', 'Soundtrack not found: ' + args['audioPath'])
    job_id = args.get('jobId') or 'film-%d' % int(time.time() * 1000)
    if not JOB_ID.fullmatch(job_id):
        raise WorkerError('INVALID_ARGS', 'jobId may use letters, digits, - and _ only')
    if job_id in worker.jobs and worker.jobs[job_id].poll() is None:
        raise WorkerError('BUSY', 'Job ' + job_id + ' is already rendering')
    scene = bpy.context.scene
    if scene.camera is None:
        raise WorkerError('NO_CAMERA', 'The scene has no active camera')

    job_dir = worker.project_dir / JOB_FOLDER / job_id
    if job_dir.exists():
        shutil.rmtree(job_dir)
    job_dir.mkdir(parents=True)
    width, height = preset_size(scene, preset['short'])
    scene_fps = scene.render.fps / scene.render.fps_base
    film_start = scene.frame_start / scene_fps
    duration = (scene.frame_end - scene.frame_start) / scene_fps
    first, frame_count = film_range(args, film_start, duration, preset['fps'])
    start_time = film_start + first / preset['fps']
    samples = args.get('samples')
    screen_titles = burned_screen_titles(worker.project_dir, start_time) if find_ffmpeg() is not None else []
    job = {
        'id': job_id,
        'projectDir': str(worker.project_dir),
        'preset': preset_name,
        'engine': engine,
        'fps': preset['fps'],
        'width': width,
        'height': height,
        'frames': frame_count,
        'duration': frame_count / preset['fps'],
        'startTime': start_time,
        'samples': int(samples) if isinstance(samples, (int, float)) and samples > 0 else preset[engine],
        'frameFormat': preset.get('frames', 'png'),
        'x264Preset': preset['x264'],
        'crf': preset['crf'],
        'output': str(output),
        'audio': str(audio) if audio else None,
        'keepFrames': bool(args.get('keepFrames')),
        'hostPid': getattr(worker, 'host_pid', None),
        'outbox': str(worker.project_dir / '.bridge' / 'outbox'),
        'screenTitles': screen_titles,
    }
    write_json_atomic(job_dir / 'job.json', job)
    bpy.ops.wm.save_as_mainfile(filepath=str(job_dir / 'scene.blend'), copy=True, relative_remap=True, compress=False)
    command = [
        bpy.app.binary_path, '--background', '--factory-startup', str(job_dir / 'scene.blend'),
        '--python-exit-code', '1', '--python', str(RENDER_JOB_SCRIPT), '--', str(job_dir / 'job.json'),
    ]
    log = (job_dir / 'render.log').open('w')
    environment = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'}
    process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=environment,
                               start_new_session=True)
    log.close()
    worker.jobs[job_id] = process
    return {'jobId': job_id, 'pid': process.pid, 'frames': frame_count, 'fps': preset['fps'], 'width': width,
            'height': height, 'engine': engine, 'jobDir': str(job_dir)}


def film_range(args, film_start, duration, fps):
    """(first frame, frame count) of the film to render: all of it, or the stretch from `from` to `to`, in the
    scene's seconds, kept inside the film. A range renders the same frames the whole film shows there."""
    total = max(1, int(round(duration * fps)))
    start, end = args.get('from'), args.get('to')
    if start is None and end is None:
        return 0, total
    if not all(value is None or isinstance(value, (int, float)) for value in (start, end)):
        raise WorkerError('INVALID_ARGS', 'from and to are seconds')
    first = 0 if start is None else min(total, max(0, int(round((start - film_start) * fps))))
    last = total if end is None else min(total, max(0, int(round((end - film_start) * fps))))
    if last <= first:
        raise WorkerError('INVALID_ARGS', 'to must come after from, inside the film')
    return first, last - first


def encode_clip(worker, args):
    """`encode_clip {frames, fps, outputPath}`: preview frames of an agent's clip as a silent MP4 the person can watch,
    with FFmpeg. Without FFmpeg `path` is None: the clip's contact sheet stands alone, as setting up Blender's own
    encoder isn't worth it for a few small frames."""
    frames = [resolve_package_path(worker.project_dir, frame) for frame in args.get('frames') or []]
    fps = args.get('fps')
    if not frames or not all(frame.is_file() for frame in frames):
        raise WorkerError('INVALID_ARGS', 'encode_clip needs frames that exist in the package')
    if not isinstance(fps, (int, float)) or not 0 < fps <= 60:
        raise WorkerError('INVALID_ARGS', 'encode_clip needs fps from 0 to 60')
    output = resolve_package_path(worker.project_dir, args.get('outputPath'))
    if output.suffix.lower() != '.mp4':
        raise WorkerError('INVALID_ARGS', 'outputPath must end in .mp4')
    ffmpeg = find_ffmpeg()
    if ffmpeg is None:
        return {'path': None}
    extension = frames[0].suffix.lower()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='mm-clip-') as folder:
        for index, frame in enumerate(frames):
            os.symlink(frame, Path(folder) / ('%05d%s' % (index, extension)))
        command = [ffmpeg, '-y', '-loglevel', 'error', '-framerate', '%g' % fps,
                   '-i', str(Path(folder) / ('%05d' + extension)), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                   '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
                   '-movflags', '+faststart', str(output)]
        completed = subprocess.run(command, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
    if completed.returncode != 0:
        raise WorkerError('FAILED', 'FFmpeg failed: ' + completed.stderr[-500:])
    return {'path': str(output)}


def cancel(worker, args):
    job_id = args.get('jobId')
    if not isinstance(job_id, str) or not JOB_ID.fullmatch(job_id):
        raise WorkerError('INVALID_ARGS', 'cancel needs a jobId')
    job_dir = worker.project_dir / JOB_FOLDER / job_id
    if not job_dir.is_dir():
        raise WorkerError('NOT_FOUND', 'Unknown job ' + job_id)
    (job_dir / 'cancel').write_text('cancel')
    process = worker.jobs.get(job_id)
    if process is not None and process.poll() is None:
        interrupt(process)
        try:
            process.wait(CANCEL_GRACE_SECONDS)
        except subprocess.TimeoutExpired:
            stop_process(process)
    finish_orphan(worker.project_dir, job_id)
    worker.jobs.pop(job_id, None)
    return {'jobId': job_id, 'canceled': True}


def interrupt(process):
    """One SIGINT: background Blender sets its break flag, which the render loop reads between samples. A second one
    would exit Blender before the job answers."""
    try:
        os.kill(process.pid, signal.SIGINT)
    except (ProcessLookupError, PermissionError):
        pass


def stop_process(process):
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(STOP_SECONDS)
    except (ProcessLookupError, subprocess.TimeoutExpired, PermissionError):
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        process.wait()


def poll_jobs(worker):
    """Reports jobs whose process ended without writing an answer"""
    for job_id, process in list(worker.jobs.items()):
        if process.poll() is None:
            continue
        finish_orphan(worker.project_dir, job_id)
        worker.jobs.pop(job_id, None)


def stop_all(worker):
    for job_id, process in list(worker.jobs.items()):
        if process.poll() is None:
            stop_process(process)
        finish_orphan(worker.project_dir, job_id)
    worker.jobs.clear()


def finish_orphan(project_dir, job_id):
    job_dir = Path(project_dir) / JOB_FOLDER / job_id
    if (job_dir / 'result.json').is_file():
        return
    canceled = (job_dir / 'cancel').is_file()
    error = CANCELED if canceled else {
        'code': 'FAILED', 'message': 'The render process ended unexpectedly. See ' + str(job_dir / 'render.log')}
    try:
        job = json.loads((job_dir / 'job.json').read_text())
    except (OSError, json.JSONDecodeError):
        job = {}
    discard_work(job, job_dir)
    finish(Path(project_dir) / '.bridge' / 'outbox', job_dir, job_id, error=error)


def finish(outbox, job_dir, job_id, result=None, error=None):
    envelope = {'id': job_id, 'ok': error is None}
    if error is None:
        envelope['result'] = result
    else:
        envelope['error'] = error
    write_json_atomic(Path(job_dir) / 'result.json', envelope)
    write_json_atomic(Path(outbox) / (job_id + '.json'), envelope)
    (Path(outbox) / (job_id + '.progress.json')).unlink(missing_ok=True)


def wait_for_job(project_dir, job_id, timeout=3600.0, on_progress=None):
    """Blocks until the job's envelope arrives; used by headless checks. Takes the envelope like the host does."""
    outbox = Path(project_dir) / '.bridge' / 'outbox'
    response = outbox / (job_id + '.json')
    progress = outbox / (job_id + '.progress.json')
    began = time.monotonic()
    while time.monotonic() - began < timeout:
        if response.is_file():
            envelope = json.loads(response.read_text())
            response.unlink(missing_ok=True)
            return envelope
        if on_progress is not None and progress.is_file():
            try:
                on_progress(json.loads(progress.read_text()))
            except (json.JSONDecodeError, OSError):
                pass
        time.sleep(0.2)
    raise TimeoutError('Render job ' + job_id + ' did not finish in time')


def preset_size(scene, short_side):
    aspect = scene.render.resolution_x / scene.render.resolution_y
    if aspect < 1:
        width, height = short_side, short_side / aspect
    else:
        width, height = short_side * aspect, short_side
    # H.264 with yuv420p needs even dimensions
    return int(round(width / 2) * 2), int(round(height / 2) * 2)


# Shared render settings


def engine_settings(scene, engine, samples, width, height):
    """Settings for one render, applied through `preview.temporary` so the scene keeps its own values"""
    settings = [
        (scene.render, 'resolution_x', width),
        (scene.render, 'resolution_y', height),
        (scene.render, 'resolution_percentage', 100),
        (scene.render.image_settings, 'file_format', 'PNG'),
        (scene.render.image_settings, 'color_mode', 'RGB'),
        (scene.render.image_settings, 'color_depth', '8'),
        (scene.render, 'film_transparent', False),
    ]
    if engine == 'cycles':
        settings += [(scene.render, 'engine', 'CYCLES')]
        if samples:
            settings += [(scene.cycles, 'samples', samples), (scene.cycles, 'use_denoising', True)]
    else:
        settings += [(scene.render, 'engine', 'BLENDER_EEVEE')]
        if samples:
            settings += [(scene.eevee, 'taa_render_samples', samples)]
    settings += no_unseen_shadows(scene)
    return settings


def shadowless(scene):
    """What casts no shadow in a film or still: the wall, which only receives them, anything the camera doesn't see,
    and anything whose Shadow visibility is off. That is decided by what an object is, where it is built: the app turns
    it off for Particles and the titles parented to the camera, and an asset's author for mist, fog cards, halos and
    glows (the assets guide), whose see-through shadow shows as no more than a faint tint while Eevee re-renders the
    shadow maps it covers every sample, half to two thirds of a Final frame on the test week's films (references.md).
    A glass marble or a glass Decor item is see-through too and casts its shadow."""
    return [obj for obj in scene.objects if obj.get('mm_role') == 'studio.wall' or not obj.visible_camera
            or not obj.visible_shadow]


def no_unseen_shadows(scene):
    return [(obj, 'visible_shadow', False) for obj in shadowless(scene)]


def use_gpu_for_cycles(scene):
    try:
        preferences = bpy.context.preferences.addons['cycles'].preferences
        preferences.compute_device_type = 'METAL'
        preferences.get_devices()
        for device in preferences.devices:
            device.use = True
        scene.cycles.device = 'GPU'
        return True
    except (KeyError, TypeError, AttributeError):
        return False


def set_time(scene, seconds):
    fps = scene.render.fps / scene.render.fps_base
    frame_float = seconds * fps
    frame = math.floor(frame_float + 1e-6)
    scene.frame_set(frame, subframe=max(0.0, frame_float - frame))


def render_still(scene, path, seconds, width, engine='eevee', samples=None):
    """Renders one frame at `seconds` to `path` with the scene aspect and returns the path"""
    height = max(2, round(width * scene.render.resolution_y / scene.render.resolution_x))
    if engine == 'cycles':
        use_gpu_for_cycles(scene)
    previous = scene.frame_current
    set_time(scene, seconds)
    try:
        with temporary([*engine_settings(scene, engine, samples, width, height), (scene.render, 'filepath', str(path))]):
            bpy.ops.render.render(write_still=True)
    finally:
        scene.frame_set(previous)
    return str(path)


# Job process side


class Canceled(Exception):
    pass


def run_job(job_path):
    job_path = Path(job_path)
    job = json.loads(job_path.read_text())
    job_dir = job_path.parent
    outbox = Path(job['outbox'])
    job_id = job['id']
    try:
        result = render_job(job, job_dir, outbox)
        finish(outbox, job_dir, job_id, result=result)
    # `cancel`'s SIGINT reaches Python as KeyboardInterrupt when it lands outside a render
    except (Canceled, KeyboardInterrupt):
        discard_work(job, job_dir)
        finish(outbox, job_dir, job_id, error=CANCELED)
    except Exception as error:  # noqa: BLE001 - every failure must reach the host as an answer
        # A render interrupted by `cancel` can fail on what it left unwritten: that is a cancel, not a failure
        canceled = (job_dir / 'cancel').is_file()
        if not canceled:
            import traceback
            traceback.print_exc()
        discard_work(job, job_dir)
        finish(outbox, job_dir, job_id, error=CANCELED if canceled else {
            'code': 'FAILED', 'message': type(error).__name__ + ': ' + str(error)})


def discard_work(job, job_dir):
    """A job that ended without a film leaves no frames, scene copy or half-written film behind, only its log and
    result: a long film's frames run to gigabytes in the package. `keepFrames` keeps them for a look."""
    if job.get('keepFrames'):
        return
    shutil.rmtree(Path(job_dir) / 'frames', ignore_errors=True)
    (Path(job_dir) / 'scene.blend').unlink(missing_ok=True)
    if job.get('output'):
        output = Path(job['output'])
        output.with_name(output.stem + '.partial.mp4').unlink(missing_ok=True)


def render_job(job, job_dir, outbox):
    scene = bpy.context.scene
    if job.get('screenTitles'):
        remove_screen_titles(scene)
    frames_dir = job_dir / 'frames'
    frames_dir.mkdir(exist_ok=True)
    engine = job['engine']
    if engine == 'cycles':
        use_gpu_for_cycles(scene)
    count = int(job['frames'])
    fps = float(job['fps'])
    progress_path = outbox / (job['id'] + '.progress.json')
    began = time.perf_counter()
    last_progress = 0.0

    def report(fraction, phase, frame=None, ms_per_frame=None):
        write_json_atomic(progress_path, {
            'id': job['id'], 'progress': max(0.0, min(1.0, fraction)), 'phase': phase, 'frame': frame,
            'frames': count, 'msPerFrame': ms_per_frame, 'updatedAt': time.time()})

    report(0.0, 'Preparing')
    settings = engine_settings(scene, engine, job['samples'], job['width'], job['height'])
    extension = frame_extension(job)
    if extension == 'jpg':
        settings += [(scene.render.image_settings, 'file_format', 'JPEG'), (scene.render.image_settings, 'quality', 92)]
    steps = whole_scene_frames(scene, job['startTime'], fps)
    with temporary(settings):
        index = 0
        while index < count:
            check_cancel(job, job_dir)
            if steps is None:
                set_time(scene, job['startTime'] + index / fps)
                scene.render.filepath = str(frames_dir / ('%05d.%s' % (index, extension)))
                bpy.ops.render.render(write_still=True)
                index += 1
            else:
                index = render_chunk(scene, frames_dir, extension, steps, index, min(count, index + CHUNK_FRAMES),
                                     lambda: check_cancel(job, job_dir))
            elapsed = time.perf_counter() - began
            now = time.monotonic()
            if now - last_progress > 0.25 or index == count:
                last_progress = now
                report(0.95 * index / count, 'Rendering frame %d of %d' % (index, count), index,
                       round(elapsed * 1000 / index, 1))
    render_seconds = time.perf_counter() - began
    check_cancel(job, job_dir)
    report(0.96, 'Encoding')
    output = Path(job['output'])
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary_output = output.with_name(output.stem + '.partial.mp4')
    encoder = encode(job, job_dir, frames_dir, temporary_output)
    temporary_output.replace(output)
    if not job.get('keepFrames'):
        shutil.rmtree(frames_dir, ignore_errors=True)
        (job_dir / 'scene.blend').unlink(missing_ok=True)
    return {
        'path': str(output),
        'frames': count,
        'fps': fps,
        'width': job['width'],
        'height': job['height'],
        'duration': count / fps,
        'engine': engine,
        'samples': job['samples'],
        'encoder': encoder,
        'renderSeconds': round(render_seconds, 2),
        'msPerFrame': round(render_seconds * 1000 / count, 1),
        'hasAudio': job.get('audio') is not None,
    }


def frame_extension(job):
    return 'jpg' if job.get('frameFormat') == 'jpg' else 'png'


def whole_scene_frames(scene, start_time, fps):
    """(first scene frame, scene frames per output frame) when every output frame falls on a whole scene frame, as at
    30 fps from a 30 or 60 fps scene; None when they need subframes"""
    scene_fps = scene.render.fps / scene.render.fps_base
    first, step = start_time * scene_fps, scene_fps / fps
    if abs(first - round(first)) > 1e-4 or abs(step - round(step)) > 1e-4 or round(step) < 1:
        return None
    return int(round(first)), int(round(step))


def render_chunk(scene, frames_dir, extension, steps, index, end, check=lambda: None):
    """Renders output frames `index` to `end - 1` as one animation render and names them by output frame; returns `end`.
    `check` runs after the render, before the frames are named, as an interrupted render leaves some unwritten."""
    first, step = steps
    with temporary([(scene, 'frame_start', first + index * step), (scene, 'frame_end', first + (end - 1) * step),
                    (scene, 'frame_step', step), (scene.render, 'filepath', str(frames_dir / '.chunk-#####')),
                    (scene.render, 'use_file_extension', True), (scene.render, 'use_overwrite', True),
                    (scene.render, 'use_placeholder', False)]):
        bpy.ops.render.render(animation=True)
    check()
    for other in range(index, end):
        os.replace(frames_dir / ('.chunk-%05d.%s' % (first + other * step, extension)),
                   frames_dir / ('%05d.%s' % (other, extension)))
    return end


def check_cancel(job, job_dir):
    if (job_dir / 'cancel').is_file():
        raise Canceled()
    host = job.get('hostPid')
    if host:
        try:
            os.kill(int(host), 0)
        except ProcessLookupError:
            raise Canceled()
        except PermissionError:
            pass


def find_ffmpeg():
    configured = os.environ.get('MIDIMARBLE_FFMPEG')
    if configured == 'blender':
        return None
    for candidate in [configured, shutil.which('ffmpeg'), *FFMPEG_CANDIDATES]:
        if candidate and Path(candidate).is_file() and os.access(candidate, os.X_OK):
            return candidate
    return None


def burned_screen_titles(project_dir, start_time):
    """Caption, song name and end card titles from the scene description, with times relative to the film's first frame"""
    path = Path(project_dir) / '.cache' / 'scene.json'
    try:
        description = json.loads(path.read_text())
    except (OSError, ValueError):
        return []
    titles = []
    for entry in description.get('wallTexts') or []:
        style = entry.get('style')
        text = str(entry.get('text') or '').strip()
        if style not in SCREEN_TITLE_STYLES or not text:
            continue
        start = entry.get('in')
        end = entry.get('out')
        titles.append({
            'text': text, 'style': style, 'size': float(entry.get('size') or 0.05), 'color': entry.get('color') or '#ffffff',
            'in': None if start is None else float(start) - start_time,
            'out': None if end is None else float(end) - start_time,
            'plate': bool(entry.get('plate')),
        })
    return titles


def remove_screen_titles(scene):
    """Removes the 3D screen titles from the film job's copy of the scene; the encoder draws them instead. Their
    timing keys drive `hide_render`, so hiding them would not hold."""
    for obj in [obj for obj in scene.objects if obj.get('mm_screen') in SCREEN_TITLE_STYLES]:
        bpy.data.objects.remove(obj, do_unlink=True)


def screen_title_filters(job, job_dir):
    """FFmpeg drawtext filters for the job's screen titles: bold text, centered, faded in and out, like the preview's
    title, with a thin dark outline and a soft shadow; a title that asks for a plate gets a soft dark box and shadow
    instead"""
    titles = job.get('screenTitles') or []
    font = next((candidate for candidate in SCREEN_TITLE_FONTS if Path(candidate).is_file()), None)
    if not titles or font is None:
        return []
    filters = []
    for index, title in enumerate(titles):
        text_file = job_dir / ('title-%d.txt' % index)
        text_file.write_text(title['text'])
        size = max(8, int(round(title['size'] * job['height'] * SCREEN_TITLE_FONT_SCALE)))
        start = title['in'] if title['in'] is not None else -1.0
        end = title['out'] if title['out'] is not None else job['duration'] + 1.0
        fade = SCREEN_TITLE_FADE
        alpha = ('if(lt(t,{s}),0,if(lt(t,{s}+{f}),(t-{s})/{f},if(lt(t,{e}-{f}),1,if(lt(t,{e}),({e}-t)/{f},0))))'
                 .format(s='%.4f' % start, e='%.4f' % end, f='%.4f' % fade))
        center_y = job['height'] / 2 * (1 - SCREEN_TITLE_HEIGHTS.get(title['style'], 0.0))
        color = '0x' + str(title['color']).lstrip('#')[:6]
        plate = (':box=1:boxcolor=black@0.28:boxborderw=%d:shadowcolor=black@0.35:shadowx=0:shadowy=%d'
                 % (max(4, size // 3), max(1, size // 24))) if title.get('plate') else (
                 ':borderw=%d:bordercolor=black@0.55:shadowcolor=black@0.35:shadowx=0:shadowy=%d'
                 % (max(1, round(size * SCREEN_TITLE_OUTLINE)), max(1, round(size * SCREEN_TITLE_DROP))))
        filters.append(
            "drawtext=fontfile='{font}':textfile='{text}':fontsize={size}:fontcolor={color}:alpha='{alpha}'"
            ":x=(w-text_w)/2:y={y:.1f}-text_h/2{plate}".format(
                font=font, text=text_file, size=size, color=color, alpha=alpha, y=center_y, plate=plate))
    return filters


def audio_fade(job):
    """(start, length) in seconds of the soundtrack's closing fade, or None for a silent film"""
    if not job.get('audio'):
        return None
    length = min(FILM_AUDIO_FADE, job['duration'])
    return job['duration'] - length, length


def encode(job, job_dir, frames_dir, output):
    ffmpeg = find_ffmpeg()
    if ffmpeg is None:
        encode_with_blender(job, frames_dir, output)
        return 'blender'
    command = [ffmpeg, '-y', '-loglevel', 'error', '-framerate', str(job['fps']), '-i', str(frames_dir / ('%05d.' + frame_extension(job)))]
    if job.get('audio'):
        command += ['-i', job['audio'], '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', AUDIO_BITRATE]
    filters = screen_title_filters(job, job_dir)
    if filters:
        command += ['-vf', ','.join(filters)]
    fade = audio_fade(job)
    if fade is not None:
        command += ['-af', 'afade=t=out:st=%.4f:d=%.4f' % fade]
    command += ['-c:v', 'libx264', '-preset', job['x264Preset'], '-crf', str(job['crf']), '-pix_fmt', 'yuv420p',
                '-movflags', '+faststart', '-t', '%.4f' % job['duration'], str(output)]
    with (job_dir / 'ffmpeg.log').open('w') as log:
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
        while process.poll() is None:
            if (job_dir / 'cancel').is_file():
                process.terminate()
                process.wait()
                raise Canceled()
            time.sleep(0.1)
    if process.returncode != 0:
        raise RuntimeError('FFmpeg failed: ' + (job_dir / 'ffmpeg.log').read_text()[-2000:])
    return 'ffmpeg'


def encode_with_blender(job, frames_dir, output):
    """Encodes the frames and soundtrack with Blender's FFmpeg through a sequencer scene"""
    frames = sorted(frames_dir.glob('*.' + frame_extension(job)))
    scene = bpy.data.scenes.new('MM encode')
    scene.render.fps = int(job['fps'])
    scene.render.fps_base = 1.0
    scene.render.resolution_x = job['width']
    scene.render.resolution_y = job['height']
    scene.render.resolution_percentage = 100
    scene.frame_start = 1
    scene.frame_end = len(frames)
    editor = scene.sequence_editor_create()
    strip = editor.strips.new_image('frames', str(frames[0]), 1, 1)
    for frame in frames[1:]:
        strip.elements.append(frame.name)
    strip.frame_final_duration = len(frames)
    if job.get('audio'):
        sound = editor.strips.new_sound('soundtrack', job['audio'], 2, 1)
        fade = audio_fade(job)
        if fade is not None:
            fps = float(job['fps'])
            for frame, volume in ((1 + fade[0] * fps, 1.0), (1 + (fade[0] + fade[1]) * fps, 0.0)):
                sound.volume = volume
                sound.keyframe_insert('volume', frame=frame)
    settings = scene.render.image_settings
    try:
        settings.media_type = 'VIDEO'
    except (AttributeError, TypeError):
        pass
    settings.file_format = 'FFMPEG'
    scene.render.ffmpeg.format = 'MPEG4'
    scene.render.ffmpeg.codec = 'H264'
    scene.render.ffmpeg.constant_rate_factor = 'HIGH'
    scene.render.ffmpeg.audio_codec = 'AAC' if job.get('audio') else 'NONE'
    scene.render.ffmpeg.audio_bitrate = int(AUDIO_BITRATE[:-1])
    scene.render.ffmpeg.audio_mixrate = 48000
    scene.render.use_sequencer = True
    scene.view_settings.view_transform = 'Standard'
    scene.render.filepath = str(output)
    scene.render.use_file_extension = False
    bpy.ops.render.render(animation=True, scene=scene.name)
    if not output.is_file():
        raise RuntimeError('Blender did not write ' + str(output))
