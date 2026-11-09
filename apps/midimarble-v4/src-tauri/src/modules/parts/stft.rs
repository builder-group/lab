//! Short-time Fourier transforms that match PyTorch's `torch.stft` and `torch.istft` as Demucs calls them: `center=True`
//! with reflect padding, a periodic Hann window and `normalized=True`. Demucs's ONNX graph leaves both to the host.

use realfft::num_complex::Complex32;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use std::sync::Arc;

pub struct Stft {
    n_fft: usize,
    hop: usize,
    window: Vec<f32>,
    forward: Arc<dyn RealToComplex<f32>>,
    inverse: Arc<dyn ComplexToReal<f32>>,
}

/// One channel's frames, frame-major: `bins` values per frame
pub struct Spectrogram {
    pub frames: usize,
    pub bins: usize,
    pub data: Vec<Complex32>,
}

impl Spectrogram {
    pub fn zeros(frames: usize, bins: usize) -> Self {
        return Self { frames, bins, data: vec![Complex32::new(0.0, 0.0); frames * bins] };
    }
}

impl Stft {
    pub fn new(n_fft: usize, hop: usize) -> Self {
        let mut planner = RealFftPlanner::<f32>::new();
        // Periodic, as `torch.hann_window` is by default
        let window = (0..n_fft)
            .map(|index| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * index as f64 / n_fft as f64).cos()) as f32)
            .collect();
        return Self { n_fft, hop, window, forward: planner.plan_fft_forward(n_fft), inverse: planner.plan_fft_inverse(n_fft) };
    }

    pub fn bins(&self) -> usize {
        return self.n_fft / 2 + 1;
    }

    pub fn forward(&self, signal: &[f32]) -> Spectrogram {
        let padded = reflect_pad(signal, self.n_fft / 2, self.n_fft / 2);
        let frames = 1 + (padded.len() - self.n_fft) / self.hop;
        let bins = self.bins();
        let scale = 1.0 / (self.n_fft as f32).sqrt();
        let mut input = self.forward.make_input_vec();
        let mut output = self.forward.make_output_vec();
        let mut data = Vec::with_capacity(frames * bins);
        for frame in 0..frames {
            let start = frame * self.hop;
            for (index, value) in input.iter_mut().enumerate() {
                *value = padded[start + index] * self.window[index];
            }
            // Only fails on wrongly sized buffers, which `make_*_vec` rules out
            self.forward.process(&mut input, &mut output).expect("FFT buffers have the planned length");
            data.extend(output.iter().map(|value| value * scale));
        }
        return Spectrogram { frames, bins, data };
    }

    /// The first `length` samples of the signal whose spectrogram this is
    pub fn inverse(&self, spectrogram: &Spectrogram, length: usize) -> Vec<f32> {
        let total = self.n_fft + self.hop * spectrogram.frames.saturating_sub(1);
        let mut signal = vec![0.0f32; total];
        let mut envelope = vec![0.0f32; total];
        // Undoes `normalized`; realfft's inverse leaves out the 1/n
        let scale = (self.n_fft as f32).sqrt() / self.n_fft as f32;
        let mut input = self.inverse.make_input_vec();
        let mut output = self.inverse.make_output_vec();
        for frame in 0..spectrogram.frames {
            input.copy_from_slice(&spectrogram.data[frame * spectrogram.bins..(frame + 1) * spectrogram.bins]);
            // A real signal's DC and Nyquist bins have no imaginary part; torch ignores it, realfft refuses it
            input[0].im = 0.0;
            let last = input.len() - 1;
            input[last].im = 0.0;
            self.inverse.process(&mut input, &mut output).expect("FFT buffers have the planned length");
            let start = frame * self.hop;
            for index in 0..self.n_fft {
                let window = self.window[index];
                signal[start + index] += output[index] * scale * window;
                envelope[start + index] += window * window;
            }
        }
        let offset = self.n_fft / 2;
        return (0..length)
            .map(|index| {
                let at = offset + index;
                if at < total && envelope[at] > 1e-11 {
                    signal[at] / envelope[at]
                } else {
                    0.0
                }
            })
            .collect();
    }
}

/// Reflect padding as numpy's and torch's `reflect`: the edge sample isn't repeated
pub fn reflect_pad(signal: &[f32], left: usize, right: usize) -> Vec<f32> {
    let length = signal.len();
    let mut padded = Vec::with_capacity(left + length + right);
    padded.extend((1..=left).rev().map(|index| signal[index.min(length - 1)]));
    padded.extend_from_slice(signal);
    padded.extend((0..right).map(|index| signal[length.saturating_sub(2 + index)]));
    return padded;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_signal(length: usize) -> Vec<f32> {
        return (0..length).map(|index| ((index as f32) * 0.37).sin() + 0.25 * ((index as f32) * 1.3).cos()).collect();
    }

    #[test]
    fn reflect_pad_mirrors_without_the_edge() {
        assert_eq!(reflect_pad(&[1.0, 2.0, 3.0, 4.0], 2, 2), vec![3.0, 2.0, 1.0, 2.0, 3.0, 4.0, 3.0, 2.0]);
    }

    /// Values from `torch.stft(x, 16, 4, window=torch.hann_window(16), normalized=True, center=True,
    /// return_complex=True)` for `x[i] = sin(0.37 i) + 0.25 cos(1.3 i)`, 40 samples, PyTorch 2.8
    #[test]
    fn forward_matches_torch() {
        let stft = Stft::new(16, 4);
        let spectrogram = stft.forward(&test_signal(40));
        assert_eq!((spectrogram.frames, spectrogram.bins), (11, 9));
        let expected = [
            (0, 0, Complex32::new(1.24088, 0.0)),
            (0, 1, Complex32::new(-0.36804, 0.0)),
            (3, 1, Complex32::new(0.96398, -0.26497)),
            (5, 3, Complex32::new(-0.14492, -0.18345)),
            (10, 8, Complex32::new(0.03328, 0.0)),
        ];
        for (frame, bin, value) in expected {
            let got = spectrogram.data[frame * spectrogram.bins + bin];
            assert!((got - value).norm() < 2e-4, "frame {} bin {}: {} vs {}", frame, bin, got, value);
        }
    }

    #[test]
    fn inverse_gives_the_signal_back() {
        let stft = Stft::new(64, 16);
        let signal = test_signal(500);
        let back = stft.inverse(&stft.forward(&signal), signal.len());
        let worst = signal.iter().zip(&back).map(|(a, b)| (a - b).abs()).fold(0.0f32, f32::max);
        assert!(worst < 1e-5, "round trip off by {}", worst);
    }
}
