//! Drum hits: librosa's `onset_detect` with its defaults, as the measurement that found 127 of 128 hits on the drums part
//! of the Jingle Bells render used it. Spectral flux of a log mel spectrogram, then its peak picking.

use realfft::RealFftPlanner;

const N_FFT: usize = 2048;
const HOP: usize = 512;
const N_MELS: usize = 128;
const TOP_DB: f64 = 80.0;
const DELTA: f64 = 0.07;

/// Seconds of each hit in a mono signal
pub fn detect_hits(samples: &[f32], sample_rate: u32) -> Vec<f64> {
    let envelope = onset_strength(samples, sample_rate);
    let rate = f64::from(sample_rate);
    // librosa's defaults for `onset_detect`, in frames at this rate
    let per_hop = rate / HOP as f64;
    let pre_max = (0.03 * per_hop).floor() as usize;
    let post_max = 1;
    let pre_avg = (0.10 * per_hop).floor() as usize;
    let post_avg = (0.10 * per_hop).floor() as usize + 1;
    let wait = (0.03 * per_hop).floor() as usize;
    return peak_pick(&normalize(envelope), pre_max, post_max, pre_avg, post_avg, DELTA, wait)
        .into_iter()
        .map(|frame| (frame * HOP) as f64 / rate)
        .collect();
}

/// librosa's `onset_strength`: the mean rise of each mel band's dB from one frame to the next, shifted by its `center` padding
fn onset_strength(samples: &[f32], sample_rate: u32) -> Vec<f64> {
    let mel = log_mel(samples, sample_rate);
    let frames = mel.len();
    if frames < 2 {
        return vec![0.0; frames];
    }
    let mut envelope = vec![0.0; frames];
    // One frame of lag plus `n_fft / (2 * hop)` frames for the centered frames
    let shift = 1 + N_FFT / (2 * HOP);
    for frame in 1..frames {
        let at = frame - 1 + shift;
        if at >= frames {
            break;
        }
        let rise: f64 = mel[frame].iter().zip(&mel[frame - 1]).map(|(now, before)| (now - before).max(0.0)).sum();
        envelope[at] = rise / N_MELS as f64;
    }
    return envelope;
}

/// Mel power spectrogram in dB, frame-major, as `power_to_db(melspectrogram(y, sr))` with librosa's defaults
fn log_mel(samples: &[f32], sample_rate: u32) -> Vec<Vec<f64>> {
    let filters = mel_filters(sample_rate);
    let window: Vec<f64> = (0..N_FFT).map(|index| 0.5 - 0.5 * (2.0 * std::f64::consts::PI * index as f64 / N_FFT as f64).cos()).collect();
    let mut planner = RealFftPlanner::<f64>::new();
    let fft = planner.plan_fft_forward(N_FFT);
    let mut input = fft.make_input_vec();
    let mut output = fft.make_output_vec();
    // `center=True` with silence around, librosa's default since 0.10
    let pad = N_FFT / 2;
    let frames = 1 + samples.len() / HOP;
    let mut mel = Vec::with_capacity(frames);
    let mut peak = f64::MIN;
    for frame in 0..frames {
        for (index, value) in input.iter_mut().enumerate() {
            let at = (frame * HOP + index) as isize - pad as isize;
            let sample = if at >= 0 && (at as usize) < samples.len() { f64::from(samples[at as usize]) } else { 0.0 };
            *value = sample * window[index];
        }
        fft.process(&mut input, &mut output).expect("FFT buffers have the planned length");
        let power: Vec<f64> = output.iter().map(|value| value.norm_sqr()).collect();
        let row: Vec<f64> = filters
            .iter()
            .map(|filter| {
                let energy: f64 = filter.iter().map(|(bin, weight)| power[*bin] * weight).sum();
                10.0 * energy.max(1e-10).log10()
            })
            .collect();
        peak = row.iter().fold(peak, |max, value| max.max(*value));
        mel.push(row);
    }
    for row in &mut mel {
        for value in row.iter_mut() {
            *value = value.max(peak - TOP_DB);
        }
    }
    return mel;
}

/// Slaney-style mel filters from 0 Hz to the Nyquist frequency, each as (bin, weight) pairs
fn mel_filters(sample_rate: u32) -> Vec<Vec<(usize, f64)>> {
    let bins = N_FFT / 2 + 1;
    let nyquist = f64::from(sample_rate) / 2.0;
    let frequencies: Vec<f64> = (0..bins).map(|bin| bin as f64 * nyquist / (bins - 1) as f64).collect();
    let top = hz_to_mel(nyquist);
    let edges: Vec<f64> = (0..N_MELS + 2).map(|index| mel_to_hz(top * index as f64 / (N_MELS + 1) as f64)).collect();
    return (0..N_MELS)
        .map(|band| {
            let (low, center, high) = (edges[band], edges[band + 1], edges[band + 2]);
            let norm = 2.0 / (high - low);
            frequencies
                .iter()
                .enumerate()
                .filter_map(|(bin, frequency)| {
                    let rising = (frequency - low) / (center - low);
                    let falling = (high - frequency) / (high - center);
                    let weight = rising.min(falling).max(0.0) * norm;
                    (weight > 0.0).then_some((bin, weight))
                })
                .collect()
        })
        .collect();
}

const MEL_STEP: f64 = 200.0 / 3.0;
const LOG_START_HZ: f64 = 1000.0;
const LOG_START_MEL: f64 = LOG_START_HZ / MEL_STEP;

fn log_step() -> f64 {
    return 6.4f64.ln() / 27.0;
}

fn hz_to_mel(hz: f64) -> f64 {
    return if hz < LOG_START_HZ { hz / MEL_STEP } else { LOG_START_MEL + (hz / LOG_START_HZ).ln() / log_step() };
}

fn mel_to_hz(mel: f64) -> f64 {
    return if mel < LOG_START_MEL { mel * MEL_STEP } else { LOG_START_HZ * ((mel - LOG_START_MEL) * log_step()).exp() };
}

fn normalize(mut envelope: Vec<f64>) -> Vec<f64> {
    let low = envelope.iter().cloned().fold(f64::INFINITY, f64::min);
    let high = envelope.iter().cloned().fold(f64::NEG_INFINITY, f64::max) - low;
    for value in &mut envelope {
        *value = (*value - low) / (high + f64::EPSILON);
    }
    return envelope;
}

/// librosa's `peak_pick`: a frame that is the largest of the `pre_max` before it, at least `delta` above the mean around it,
/// and more than `wait` frames after the last peak
fn peak_pick(values: &[f64], pre_max: usize, post_max: usize, pre_avg: usize, post_avg: usize, delta: f64, wait: usize) -> Vec<usize> {
    let mut peaks = Vec::new();
    let mut last: Option<usize> = None;
    for (frame, value) in values.iter().enumerate() {
        if *value <= 0.0 {
            continue;
        }
        let around_max = values[frame.saturating_sub(pre_max)..(frame + post_max).min(values.len())].iter().cloned().fold(f64::MIN, f64::max);
        if *value != around_max {
            continue;
        }
        let around = &values[frame.saturating_sub(pre_avg)..(frame + post_avg).min(values.len())];
        let mean = around.iter().sum::<f64>() / around.len() as f64;
        if *value < mean + delta {
            continue;
        }
        if last.map_or(true, |previous| frame > previous + wait) {
            peaks.push(frame);
            last = Some(frame);
        }
    }
    return peaks;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Short noise bursts, as a drum's hits, at known times
    fn clicks(times: &[f64], rate: u32, seconds: f64) -> Vec<f32> {
        let mut samples = vec![0.0f32; (f64::from(rate) * seconds) as usize];
        let mut seed = 12345u32;
        for time in times {
            let start = (time * f64::from(rate)) as usize;
            for index in 0..(rate as usize / 20) {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12345);
                let noise = ((seed >> 16) as f32 / 32768.0) - 1.0;
                let decay = (-(index as f32) / (rate as f32 / 200.0)).exp();
                if let Some(sample) = samples.get_mut(start + index) {
                    *sample += 0.8 * noise * decay;
                }
            }
        }
        return samples;
    }

    #[test]
    fn finds_each_hit_within_a_frame() {
        let times = [0.5, 0.75, 1.0, 1.5, 1.625, 2.25, 3.0];
        let hits = detect_hits(&clicks(&times, 44100, 3.5), 44100);
        assert_eq!(hits.len(), times.len(), "hits {:?}", hits);
        for (hit, time) in hits.iter().zip(times) {
            assert!((hit - time).abs() < 0.03, "{} found at {}", time, hit);
        }
    }

    #[test]
    fn silence_has_no_hits() {
        assert!(detect_hits(&vec![0.0; 44100], 44100).is_empty());
        assert!(detect_hits(&[], 44100).is_empty());
    }

    #[test]
    fn mel_scale_round_trips() {
        for hz in [0.0, 440.0, 1000.0, 8000.0] {
            assert!((mel_to_hz(hz_to_mel(hz)) - hz).abs() < 1e-6);
        }
    }

    #[test]
    fn peaks_wait_and_rise_above_their_surroundings() {
        let values = [0.0, 0.1, 1.0, 0.2, 0.9, 0.1, 0.0, 0.0, 0.8, 0.0];
        // The 0.9 two frames after a peak is inside the wait
        assert_eq!(peak_pick(&values, 1, 1, 2, 3, 0.07, 2), vec![2, 8]);
    }
}
