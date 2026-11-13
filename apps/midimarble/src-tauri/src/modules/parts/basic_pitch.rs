//! Spotify's Basic Pitch: which notes a part plays. The model ships with the app (`resources/basic-pitch/nmp.onnx`,
//! Apache-2.0). Windowing and note decoding follow `basic_pitch` 0.4.0's `inference.py` and `note_creation.py` with the
//! defaults `predict` uses; pitch bends are left out, as a marble's strike has none.

use ort::environment::Environment;
use ort::session::Session;
use ort::value::Tensor;
use std::path::Path;

pub const SAMPLE_RATE: u32 = 22050;
const FFT_HOP: usize = 256;
const WINDOW: usize = 22050 * 2 - FFT_HOP;
const FRAMES_PER_WINDOW: usize = 172;
const OVERLAP_FRAMES: usize = 30;
const OVERLAP: usize = OVERLAP_FRAMES * FFT_HOP;
const WINDOW_HOP: usize = WINDOW - OVERLAP;
const PITCHES: usize = 88;
const LOWEST_PITCH: u8 = 21;
// `predict`'s defaults
const ONSET_THRESHOLD: f32 = 0.5;
const FRAME_THRESHOLD: f32 = 0.3;
/// 127.7 ms in frames, rounded
const MIN_NOTE_FRAMES: usize = 11;
const ENERGY_TOLERANCE: usize = 11;
/// Windows per model call
const BATCH: usize = 8;

const INPUT: &str = "serving_default_input_2:0";
const NOTE_OUTPUT: &str = "StatefulPartitionedCall:1";
const ONSET_OUTPUT: &str = "StatefulPartitionedCall:2";

/// A note as Basic Pitch hears it: seconds, MIDI pitch and its own 0 to 1 amplitude
#[derive(Debug, Clone, PartialEq)]
pub struct HeardNote {
    pub start: f64,
    pub end: f64,
    pub pitch: u8,
    pub amplitude: f32,
}

pub struct Transcriber {
    session: Session,
}

impl Transcriber {
    pub fn new(environment: &Environment, model: &Path, threads: usize) -> Result<Self, String> {
        let session = super::runtime::session(environment, model, threads)?;
        return Ok(Self { session });
    }

    /// Notes in mono audio at 22 050 Hz
    pub fn transcribe(&mut self, samples: &[f32]) -> Result<Vec<HeardNote>, String> {
        let (frames, onsets) = self.activations(samples)?;
        return Ok(decode_notes(&frames, &onsets));
    }

    /// The model's note and onset activations, one row of 88 pitches per frame of 256 samples
    fn activations(&mut self, samples: &[f32]) -> Result<(Vec<[f32; PITCHES]>, Vec<[f32; PITCHES]>), String> {
        let mut padded = vec![0.0f32; OVERLAP / 2];
        padded.extend_from_slice(samples);
        let starts: Vec<usize> = (0..padded.len()).step_by(WINDOW_HOP).collect();
        let keep = FRAMES_PER_WINDOW - OVERLAP_FRAMES;
        let mut frames = Vec::with_capacity(starts.len() * keep);
        let mut onsets = Vec::with_capacity(starts.len() * keep);
        for batch in starts.chunks(BATCH) {
            let mut input = vec![0.0f32; batch.len() * WINDOW];
            for (slot, start) in batch.iter().enumerate() {
                let end = (start + WINDOW).min(padded.len());
                input[slot * WINDOW..slot * WINDOW + (end - start)].copy_from_slice(&padded[*start..end]);
            }
            let tensor = Tensor::from_array((vec![batch.len() as i64, WINDOW as i64, 1], input)).map_err(|error| error.to_string())?;
            let outputs = self.session.run(ort::inputs![INPUT => tensor]).map_err(|error| error.to_string())?;
            let (_, note) = outputs[NOTE_OUTPUT].try_extract_tensor::<f32>().map_err(|error| error.to_string())?;
            let (_, onset) = outputs[ONSET_OUTPUT].try_extract_tensor::<f32>().map_err(|error| error.to_string())?;
            for slot in 0..batch.len() {
                // Each window's first and last 15 frames overlap its neighbours
                for frame in OVERLAP_FRAMES / 2..FRAMES_PER_WINDOW - OVERLAP_FRAMES / 2 {
                    let at = (slot * FRAMES_PER_WINDOW + frame) * PITCHES;
                    frames.push(row(&note[at..at + PITCHES]));
                    onsets.push(row(&onset[at..at + PITCHES]));
                }
            }
        }
        let kept = (samples.len() as f64 * (f64::from(SAMPLE_RATE) / FFT_HOP as f64).floor() / f64::from(SAMPLE_RATE)).floor() as usize;
        frames.truncate(kept);
        onsets.truncate(kept);
        return Ok((frames, onsets));
    }
}

fn row(values: &[f32]) -> [f32; PITCHES] {
    let mut row = [0.0; PITCHES];
    row.copy_from_slice(values);
    return row;
}

/// Seconds of an unwrapped frame: `model_frames_to_time`, including its correction for the windows' overlap
pub fn frame_time(frame: usize) -> f64 {
    let hop = FFT_HOP as f64 / f64::from(SAMPLE_RATE);
    let window_offset = hop * (FRAMES_PER_WINDOW as f64 - WINDOW as f64 / FFT_HOP as f64) + 0.0018;
    return frame as f64 * hop - window_offset * (frame / FRAMES_PER_WINDOW) as f64;
}

/// `output_to_notes_polyphonic` with inferred onsets and the melodia trick, then frames as seconds
pub fn decode_notes(frames: &[[f32; PITCHES]], onsets: &[[f32; PITCHES]]) -> Vec<HeardNote> {
    let count = frames.len();
    if count < 3 {
        return Vec::new();
    }
    let onsets = inferred_onsets(onsets, frames);
    let mut remaining: Vec<[f32; PITCHES]> = frames.to_vec();
    let mut notes: Vec<(usize, usize, usize, f32)> = Vec::new();
    // Onset peaks over the threshold, latest first and the highest pitch first within a frame
    let mut starts = Vec::new();
    for frame in 1..count - 1 {
        for pitch in 0..PITCHES {
            let value = onsets[frame][pitch];
            if value > onsets[frame - 1][pitch] && value > onsets[frame + 1][pitch] && value >= ONSET_THRESHOLD {
                starts.push((frame, pitch));
            }
        }
    }
    for &(start, pitch) in starts.iter().rev() {
        if start >= count - 1 {
            continue;
        }
        let mut frame = start + 1;
        let mut below = 0;
        while frame < count - 1 && below < ENERGY_TOLERANCE {
            if remaining[frame][pitch] < FRAME_THRESHOLD {
                below += 1;
            } else {
                below = 0;
            }
            frame += 1;
        }
        frame -= below;
        if frame - start <= MIN_NOTE_FRAMES {
            continue;
        }
        clear(&mut remaining, start, frame, pitch);
        notes.push((start, frame, pitch, mean(frames, start, frame, pitch)));
    }
    // Melodia: what's left above the frame threshold, loudest first, grows a note both ways from its peak
    loop {
        let mut peak = (0usize, 0usize, f32::MIN);
        for (frame, values) in remaining.iter().enumerate() {
            for (pitch, value) in values.iter().enumerate() {
                if *value > peak.2 {
                    peak = (frame, pitch, *value);
                }
            }
        }
        let (middle, pitch, value) = peak;
        if value <= FRAME_THRESHOLD {
            break;
        }
        remaining[middle][pitch] = 0.0;
        let mut frame = middle + 1;
        let mut below = 0;
        while frame < count - 1 && below < ENERGY_TOLERANCE {
            if remaining[frame][pitch] < FRAME_THRESHOLD {
                below += 1;
            } else {
                below = 0;
            }
            clear(&mut remaining, frame, frame + 1, pitch);
            frame += 1;
        }
        let end = frame - 1 - below;
        let mut frame = middle as isize - 1;
        let mut below = 0;
        while frame > 0 && below < ENERGY_TOLERANCE {
            if remaining[frame as usize][pitch] < FRAME_THRESHOLD {
                below += 1;
            } else {
                below = 0;
            }
            clear(&mut remaining, frame as usize, frame as usize + 1, pitch);
            frame -= 1;
        }
        let start = (frame + 1 + below as isize).max(0) as usize;
        if end <= start || end - start <= MIN_NOTE_FRAMES {
            continue;
        }
        notes.push((start, end, pitch, mean(frames, start, end, pitch)));
    }
    return notes
        .into_iter()
        .map(|(start, end, pitch, amplitude)| HeardNote { start: frame_time(start), end: frame_time(end), pitch: pitch as u8 + LOWEST_PITCH, amplitude })
        .collect();
}

/// The model's onsets, or a frame's sharp rise over the two frames before it where that is larger, rescaled to the same peak
fn inferred_onsets(onsets: &[[f32; PITCHES]], frames: &[[f32; PITCHES]]) -> Vec<[f32; PITCHES]> {
    let at = |frame: isize, pitch: usize| if frame < 0 { 0.0 } else { frames[frame as usize][pitch] };
    let mut rises = vec![[0.0f32; PITCHES]; frames.len()];
    let mut highest_rise = 0.0f32;
    for frame in 2..frames.len() {
        for pitch in 0..PITCHES {
            let now = frames[frame][pitch];
            let rise = (now - at(frame as isize - 1, pitch)).min(now - at(frame as isize - 2, pitch)).max(0.0);
            rises[frame][pitch] = rise;
            highest_rise = highest_rise.max(rise);
        }
    }
    let highest_onset = onsets.iter().flat_map(|values| values.iter()).cloned().fold(0.0f32, f32::max);
    let scale = if highest_rise > 0.0 { highest_onset / highest_rise } else { 0.0 };
    return onsets
        .iter()
        .zip(&rises)
        .map(|(onset, rise)| {
            let mut merged = [0.0f32; PITCHES];
            for pitch in 0..PITCHES {
                merged[pitch] = onset[pitch].max(rise[pitch] * scale);
            }
            merged
        })
        .collect();
}

/// Takes a note's energy, and its neighbours' a semitone either side, out of what melodia may still find
fn clear(remaining: &mut [[f32; PITCHES]], from: usize, to: usize, pitch: usize) {
    for values in &mut remaining[from..to] {
        values[pitch] = 0.0;
        if pitch + 1 < PITCHES {
            values[pitch + 1] = 0.0;
        }
        if pitch > 0 {
            values[pitch - 1] = 0.0;
        }
    }
}

fn mean(frames: &[[f32; PITCHES]], from: usize, to: usize, pitch: usize) -> f32 {
    let values = &frames[from..to];
    return values.iter().map(|row| row[pitch]).sum::<f32>() / values.len().max(1) as f32;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Activations of one note held at a pitch from `start` for `length` frames, its onset peaking on the first frame
    fn held(count: usize, notes: &[(usize, usize, usize)]) -> (Vec<[f32; PITCHES]>, Vec<[f32; PITCHES]>) {
        let mut frames = vec![[0.0f32; PITCHES]; count];
        let mut onsets = vec![[0.0f32; PITCHES]; count];
        for &(start, length, pitch) in notes {
            for frame in start..start + length {
                frames[frame][pitch] = 0.8;
            }
            onsets[start][pitch] = 0.9;
        }
        return (frames, onsets);
    }

    #[test]
    fn a_held_note_is_one_note_with_its_times() {
        let (frames, onsets) = held(200, &[(20, 30, 39)]);
        let notes = decode_notes(&frames, &onsets);
        assert_eq!(notes.len(), 1, "{:?}", notes);
        let note = &notes[0];
        assert_eq!(note.pitch, 60);
        assert!((note.start - frame_time(20)).abs() < 1e-9);
        assert!((note.end - frame_time(50)).abs() < 1e-9);
        assert!((note.amplitude - 0.8).abs() < 1e-6);
    }

    #[test]
    fn a_note_shorter_than_128_ms_goes() {
        let (frames, onsets) = held(200, &[(20, 10, 39), (100, 30, 44)]);
        let pitches: Vec<u8> = decode_notes(&frames, &onsets).iter().map(|note| note.pitch).collect();
        assert_eq!(pitches, vec![65]);
    }

    #[test]
    fn a_sound_without_an_onset_is_still_found() {
        // Melodia finds what the onsets missed: a held note with no onset peak
        let (frames, mut onsets) = held(200, &[(40, 40, 50)]);
        onsets[40][50] = 0.0;
        let notes = decode_notes(&frames, &onsets);
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].pitch, 71);
    }

    #[test]
    fn frame_times_skip_the_overlap_between_windows() {
        assert_eq!(frame_time(0), 0.0);
        let hop = 256.0 / 22050.0;
        assert!((frame_time(171) - 171.0 * hop).abs() < 1e-12);
        // From the second window on, times run a little behind the frame count
        assert!(frame_time(172) < 172.0 * hop - 0.01);
    }
}
