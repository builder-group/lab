//! Meta's Demucs (`htdemucs_6s`) through ONNX Runtime: the song in 7.8 s segments overlapping by a quarter, each through
//! the exported graph, blended back with Demucs's triangular weights. The graph is `HTDemucs.forward` between its
//! spectrogram and its mask (`scripts/splitter/export_onnx.py`), so the host does the spectrogram, the mask and the inverse
//! spectrogram here, as `demucs` 4.1.0's `apply_model(shifts=0, split=True, overlap=0.25)` and `HTDemucs._spec`, `_mask`
//! and `_ispec` do.

use super::stft::{reflect_pad, Spectrogram, Stft};
use ort::environment::Environment;
use ort::session::Session;
use ort::value::Tensor;
use realfft::num_complex::Complex32;
use std::path::Path;

pub const SAMPLE_RATE: u32 = 44100;
/// The model's 7.8 s training segment
pub const SEGMENT: usize = 343_980;
/// The parts in the order the model gives them
pub const SOURCES: [&str; 6] = ["drums", "bass", "other", "vocals", "guitar", "piano"];
const N_FFT: usize = 4096;
const HOP: usize = N_FFT / 4;
const BINS: usize = N_FFT / 2;
/// Spectrogram frames of a segment: `ceil(SEGMENT / HOP)`
const FRAMES: usize = (SEGMENT + HOP - 1) / HOP;
/// `HTDemucs._spec`'s padding each side, so the frames it keeps are centered on the segment
const SPEC_PAD: usize = HOP / 2 * 3;
const OVERLAP: f64 = 0.25;

/// Each part's left and right, the length of the song
pub type Parts = Vec<[Vec<f32>; 2]>;

pub struct Separator {
    session: Session,
    stft: Stft,
}

impl Separator {
    pub fn new(environment: &Environment, model: &Path, threads: usize) -> Result<Self, String> {
        let session = super::runtime::session(environment, model, threads)?;
        return Ok(Self { session, stft: Stft::new(N_FFT, HOP) });
    }

    /// Stereo audio at 44.1 kHz into its six parts. `progress` hears each segment done, of how many.
    pub fn separate(&mut self, left: &[f32], right: &[f32], mut progress: impl FnMut(usize, usize)) -> Result<Parts, String> {
        let length = left.len();
        // As `demucs.separate` does: the song at unit spread, put back at the end
        let reference = super::audio::mono(left, right);
        let (mean, spread) = mean_and_spread(&reference);
        let normalized: [Vec<f32>; 2] = [left, right].map(|channel| channel.iter().map(|value| (value - mean) / spread).collect());
        let weight = transition_weight();
        let offsets = segment_offsets(length);
        let mut parts: Parts = (0..SOURCES.len()).map(|_| [vec![0.0f32; length], vec![0.0f32; length]]).collect();
        let mut weights = vec![0.0f32; length];
        for (index, offset) in offsets.iter().enumerate() {
            let covered = SEGMENT.min(length - offset);
            let segment = [0, 1].map(|channel| padded_segment(&normalized[channel], *offset, covered));
            let separated = self.run_segment(&segment)?;
            // `center_trim`: the part of the padded segment that covers the song
            let trim = (SEGMENT - covered) / 2;
            for (source, channels) in separated.iter().enumerate() {
                for channel in 0..2 {
                    let target = &mut parts[source][channel][*offset..offset + covered];
                    for (sample, (value, weight)) in target.iter_mut().zip(channels[channel][trim..trim + covered].iter().zip(&weight)) {
                        *sample += value * weight;
                    }
                }
            }
            for (total, weight) in weights[*offset..offset + covered].iter_mut().zip(&weight) {
                *total += weight;
            }
            progress(index + 1, offsets.len());
        }
        for channels in &mut parts {
            for channel in channels.iter_mut() {
                for (sample, total) in channel.iter_mut().zip(&weights) {
                    *sample = *sample / total * spread + mean;
                }
            }
        }
        return Ok(parts);
    }

    /// One segment through the graph: per part, left and right, `SEGMENT` long
    fn run_segment(&mut self, segment: &[Vec<f32>; 2]) -> Result<Vec<[Vec<f32>; 2]>, String> {
        let magnitude = segment_magnitude(&self.stft, segment);
        let mut mix = Vec::with_capacity(2 * SEGMENT);
        mix.extend_from_slice(&segment[0]);
        mix.extend_from_slice(&segment[1]);
        let mix = Tensor::from_array((vec![1i64, 2, SEGMENT as i64], mix)).map_err(|error| error.to_string())?;
        let magnitude = Tensor::from_array((vec![1i64, 4, BINS as i64, FRAMES as i64], magnitude)).map_err(|error| error.to_string())?;
        let outputs = self.session.run(ort::inputs!["mix" => mix, "mag" => magnitude]).map_err(|error| error.to_string())?;
        let (_, spectra) = outputs["x"].try_extract_tensor::<f32>().map_err(|error| error.to_string())?;
        let (_, waves) = outputs["xt"].try_extract_tensor::<f32>().map_err(|error| error.to_string())?;
        let plane = BINS * FRAMES;
        return Ok((0..SOURCES.len())
            .map(|source| {
                [0, 1].map(|channel| {
                    let at = (source * 4 + channel * 2) * plane;
                    let spectrum = inverse_segment(&self.stft, &spectra[at..at + plane], &spectra[at + plane..at + 2 * plane]);
                    let wave = &waves[(source * 2 + channel) * SEGMENT..(source * 2 + channel + 1) * SEGMENT];
                    wave.iter().zip(&spectrum).map(|(a, b)| a + b).collect()
                })
            })
            .collect());
    }
}

/// Mean and sample standard deviation, as torch's `mean` and `std`; silence keeps a spread of 1
fn mean_and_spread(values: &[f32]) -> (f32, f32) {
    let count = values.len().max(2) as f64;
    let mean = values.iter().map(|value| f64::from(*value)).sum::<f64>() / count;
    let variance = values.iter().map(|value| (f64::from(*value) - mean).powi(2)).sum::<f64>() / (count - 1.0);
    let spread = variance.sqrt();
    return (mean as f32, if spread > 1e-8 { spread as f32 } else { 1.0 });
}

/// Where each segment starts: every three quarters of a segment
pub fn segment_offsets(length: usize) -> Vec<usize> {
    let stride = ((1.0 - OVERLAP) * SEGMENT as f64) as usize;
    return (0..length).step_by(stride).collect();
}

/// Demucs's blend: rising from the segment's start to its middle and falling to its end
pub fn transition_weight() -> Vec<f32> {
    let half = SEGMENT / 2;
    let peak = half.max(SEGMENT - half) as f32;
    return (1..=half).chain((1..=SEGMENT - half).rev()).map(|value| value as f32 / peak).collect();
}

/// A segment of `SEGMENT` samples centered on the `covered` samples from `offset`, as `TensorChunk.padded` takes it: the
/// song around it where there is some, silence past either end
pub fn padded_segment(channel: &[f32], offset: usize, covered: usize) -> Vec<f32> {
    let start = offset as isize - ((SEGMENT - covered) / 2) as isize;
    let from = start.max(0) as usize;
    let to = ((start + SEGMENT as isize) as usize).min(channel.len());
    let mut segment = vec![0.0f32; SEGMENT];
    let into = (from as isize - start) as usize;
    segment[into..into + (to - from)].copy_from_slice(&channel[from..to]);
    return segment;
}

/// `HTDemucs._spec` then `_magnitude`: left real, left imaginary, right real, right imaginary, each bins by frames
pub fn segment_magnitude(stft: &Stft, segment: &[Vec<f32>; 2]) -> Vec<f32> {
    let mut magnitude = vec![0.0f32; 4 * BINS * FRAMES];
    for (channel, samples) in segment.iter().enumerate() {
        let padded = reflect_pad(samples, SPEC_PAD, SPEC_PAD + FRAMES * HOP - samples.len());
        let spectrogram = stft.forward(&padded);
        // Two frames each side come from the padding; the last bin is dropped
        for frame in 0..FRAMES {
            for bin in 0..BINS {
                let value = spectrogram.data[(frame + 2) * spectrogram.bins + bin];
                magnitude[((channel * 2) * BINS + bin) * FRAMES + frame] = value.re;
                magnitude[((channel * 2 + 1) * BINS + bin) * FRAMES + frame] = value.im;
            }
        }
    }
    return magnitude;
}

/// `HTDemucs._mask` then `_ispec` for one channel: its real and imaginary planes, bins by frames, back to `SEGMENT` samples
pub fn inverse_segment(stft: &Stft, real: &[f32], imaginary: &[f32]) -> Vec<f32> {
    let mut spectrogram = Spectrogram::zeros(FRAMES + 4, BINS + 1);
    for frame in 0..FRAMES {
        for bin in 0..BINS {
            spectrogram.data[(frame + 2) * spectrogram.bins + bin] = Complex32::new(real[bin * FRAMES + frame], imaginary[bin * FRAMES + frame]);
        }
    }
    let samples = stft.inverse(&spectrogram, FRAMES * HOP + 2 * SPEC_PAD);
    return samples[SPEC_PAD..SPEC_PAD + SEGMENT].to_vec();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segments_overlap_by_a_quarter_and_cover_the_song() {
        assert_eq!(segment_offsets(10), vec![0]);
        let offsets = segment_offsets(SEGMENT * 3);
        assert_eq!(offsets[1], 257_985);
        assert!(offsets.last().unwrap() + SEGMENT >= SEGMENT * 3);
    }

    #[test]
    fn the_blend_rises_to_one_and_falls() {
        let weight = transition_weight();
        assert_eq!(weight.len(), SEGMENT);
        assert_eq!(weight[SEGMENT / 2 - 1], 1.0);
        assert_eq!(weight[SEGMENT / 2], 1.0);
        assert!(weight[0] > 0.0 && weight[0] < 1e-5);
        assert!((weight[SEGMENT - 1] - weight[0]).abs() < 1e-9);
    }

    #[test]
    fn a_short_last_segment_takes_the_song_before_it() {
        let song: Vec<f32> = (0..SEGMENT + 1000).map(|index| index as f32).collect();
        // The last 1000 samples sit in the middle of their segment, with the song before them and silence after
        let segment = padded_segment(&song, SEGMENT, 1000);
        let trim = (SEGMENT - 1000) / 2;
        assert_eq!(segment[trim], SEGMENT as f32);
        assert_eq!(segment[trim + 999], (SEGMENT + 999) as f32);
        assert_eq!(segment[0], (SEGMENT - trim) as f32);
        assert_eq!(segment[SEGMENT - 1], 0.0);
    }

    #[test]
    fn the_spectrogram_the_graph_reads_gives_the_segment_back() {
        let stft = Stft::new(N_FFT, HOP);
        let segment = [0, 1].map(|channel| (0..SEGMENT).map(|index| ((index as f32) * (0.01 + 0.003 * channel as f32)).sin() * 0.3).collect::<Vec<f32>>());
        let magnitude = segment_magnitude(&stft, &segment);
        assert_eq!(magnitude.len(), 4 * BINS * FRAMES);
        let plane = BINS * FRAMES;
        for channel in 0..2 {
            let back = inverse_segment(&stft, &magnitude[channel * 2 * plane..(channel * 2 + 1) * plane], &magnitude[(channel * 2 + 1) * plane..(channel * 2 + 2) * plane]);
            let worst = back.iter().zip(&segment[channel]).map(|(a, b)| (a - b).abs()).fold(0.0f32, f32::max);
            // The frames the graph sees miss the segment's outer edges only, where the blend's weight is near 0
            let inner = back[HOP * 2..SEGMENT - HOP * 2].iter().zip(&segment[channel][HOP * 2..SEGMENT - HOP * 2]).map(|(a, b)| (a - b).abs()).fold(0.0f32, f32::max);
            assert!(inner < 1e-4, "channel {} off by {} inside, {} at the edges", channel, inner, worst);
        }
    }

    #[test]
    fn spread_is_the_sample_spread() {
        let (mean, spread) = mean_and_spread(&[1.0, 2.0, 3.0, 4.0]);
        assert!((mean - 2.5).abs() < 1e-6);
        assert!((spread - 1.290_994).abs() < 1e-5);
        assert_eq!(mean_and_spread(&[0.0; 8]).1, 1.0);
    }
}
