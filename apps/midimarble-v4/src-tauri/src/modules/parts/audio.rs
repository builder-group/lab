//! Reading a recording into samples, changing its sample rate and writing a part as a WAV file

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{Decoder, DecoderOptions};
use symphonia::core::errors::Error as DecodeError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

/// A recording's samples, one list per channel
pub struct Decoded {
    pub sample_rate: u32,
    pub channels: Vec<Vec<f32>>,
}

impl Decoded {
    pub fn duration(&self) -> f64 {
        return self.channels.first().map_or(0, Vec::len) as f64 / f64::from(self.sample_rate.max(1));
    }
}

/// Decodes the first audio track of a WAV, MP3, AAC or ALAC in MP4 or M4A, FLAC, Ogg Vorbis or AIFF file. A video's
/// picture is skipped.
pub fn decode_file(path: &Path) -> Result<Decoded, String> {
    let file = File::open(path).map_err(|error| error.to_string())?;
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(extension) = path.extension().and_then(|value| value.to_str()) {
        hint.with_extension(extension);
    }
    let probed = symphonia::default::get_probe()
        // Gapless: an MP3's or AAC's encoder delay is cut, so times match the song as it was recorded
        .format(&hint, stream, &FormatOptions { enable_gapless: true, ..Default::default() }, &MetadataOptions::default())
        .map_err(|error| error.to_string())?;
    let mut format = probed.format;
    let codecs = symphonia::default::get_codecs();
    let (track_id, mut decoder): (u32, Box<dyn Decoder>) = format
        .tracks()
        .iter()
        .find_map(|track| codecs.make(&track.codec_params, &DecoderOptions::default()).ok().map(|decoder| (track.id, decoder)))
        .ok_or_else(|| "it has no sound MidiMarble can read".to_string())?;
    let mut sample_rate = decoder.codec_params().sample_rate.unwrap_or(0);
    let mut channels: Vec<Vec<f32>> = Vec::new();
    let mut buffer: Option<SampleBuffer<f32>> = None;
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(DecodeError::IoError(error)) if error.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(DecodeError::ResetRequired) => break,
            Err(error) => return Err(error.to_string()),
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            // A damaged packet is skipped, as players do
            Err(DecodeError::DecodeError(_)) => continue,
            Err(error) => return Err(error.to_string()),
        };
        let spec = *decoded.spec();
        sample_rate = spec.rate;
        let count = spec.channels.count();
        if channels.len() < count {
            channels.resize_with(count, Vec::new);
        }
        let needed = decoded.capacity() as u64;
        if buffer.as_ref().map_or(true, |held| held.capacity() < needed as usize) {
            buffer = Some(SampleBuffer::new(needed, spec));
        }
        let held = buffer.as_mut().expect("set just above");
        held.copy_interleaved_ref(decoded);
        for frame in held.samples().chunks(count) {
            for (channel, value) in frame.iter().enumerate() {
                channels[channel].push(*value);
            }
        }
    }
    if channels.first().map_or(true, Vec::is_empty) || sample_rate == 0 {
        return Err("it has no sound MidiMarble can read".to_string());
    }
    return Ok(Decoded { sample_rate, channels });
}

/// Left and right: a mono recording on both, the first two channels of a wider one
pub fn stereo(decoded: &Decoded) -> [Vec<f32>; 2] {
    let left = decoded.channels[0].clone();
    let right = decoded.channels.get(1).cloned().unwrap_or_else(|| left.clone());
    return [left, right];
}

pub fn mono(left: &[f32], right: &[f32]) -> Vec<f32> {
    return left.iter().zip(right).map(|(a, b)| 0.5 * (a + b)).collect();
}

/// Power in dB relative to `reference`'s; very quiet is -120
pub fn level_db(samples: &[f32], reference: &[f32]) -> f64 {
    let power = |values: &[f32]| values.iter().map(|value| f64::from(*value) * f64::from(*value)).sum::<f64>();
    let reference = power(reference);
    if reference <= 0.0 {
        return -120.0;
    }
    return (10.0 * (power(samples) / reference + 1e-12).log10()).max(-120.0);
}

// Zero crossings of the interpolation kernel each side, and table steps between two input samples
const KERNEL_ZEROS: usize = 24;
const TABLE_STEPS: usize = 512;
const KAISER_BETA: f64 = 8.6;

/// Changes the sample rate with a Kaiser-windowed sinc, cut a little under the lower Nyquist frequency
pub fn resample(input: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || input.is_empty() {
        return input.to_vec();
    }
    let ratio = f64::from(to) / f64::from(from);
    let cutoff = ratio.min(1.0) * 0.94;
    // How far the kernel reaches, in input samples
    let reach = KERNEL_ZEROS as f64 / cutoff;
    let table_len = (reach * TABLE_STEPS as f64).ceil() as usize + 2;
    let table: Vec<f64> = (0..table_len)
        .map(|step| {
            let distance = step as f64 / TABLE_STEPS as f64;
            if distance >= reach {
                return 0.0;
            }
            let x = cutoff * distance;
            let sinc = if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x) };
            let edge = distance / reach;
            cutoff * sinc * bessel_i0(KAISER_BETA * (1.0 - edge * edge).sqrt()) / bessel_i0(KAISER_BETA)
        })
        .collect();
    let kernel = |distance: f64| -> f64 {
        let position = distance.abs() * TABLE_STEPS as f64;
        let index = position as usize;
        if index + 1 >= table.len() {
            return 0.0;
        }
        let fraction = position - index as f64;
        return table[index] * (1.0 - fraction) + table[index + 1] * fraction;
    };
    let output_len = ((input.len() as f64) * ratio).ceil() as usize;
    let span = reach.ceil() as isize;
    let last = input.len() as isize - 1;
    return (0..output_len)
        .map(|index| {
            let at = index as f64 / ratio;
            let center = at.floor() as isize;
            let mut sum = 0.0;
            for source in (center - span + 1).max(0)..=(center + span).min(last) {
                sum += f64::from(input[source as usize]) * kernel(at - source as f64);
            }
            sum as f32
        })
        .collect();
}

fn bessel_i0(x: f64) -> f64 {
    let mut sum = 1.0;
    let mut term = 1.0;
    let half = x / 2.0;
    for k in 1..50 {
        term *= (half / k as f64) * (half / k as f64);
        sum += term;
        if term < sum * 1e-12 {
            break;
        }
    }
    return sum;
}

/// A 16-bit PCM WAV of one or two channels
pub fn write_wav(path: &Path, sample_rate: u32, channels: &[&[f32]]) -> Result<(), String> {
    let count = channels.len() as u16;
    let frames = channels.first().map_or(0, |channel| channel.len());
    let data_bytes = (frames * channels.len() * 2) as u32;
    let file = File::create(path).map_err(|error| error.to_string())?;
    let mut out = BufWriter::new(file);
    let mut header = Vec::with_capacity(44);
    header.extend_from_slice(b"RIFF");
    header.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    header.extend_from_slice(b"WAVEfmt ");
    header.extend_from_slice(&16u32.to_le_bytes());
    header.extend_from_slice(&1u16.to_le_bytes());
    header.extend_from_slice(&count.to_le_bytes());
    header.extend_from_slice(&sample_rate.to_le_bytes());
    header.extend_from_slice(&(sample_rate * u32::from(count) * 2).to_le_bytes());
    header.extend_from_slice(&(count * 2).to_le_bytes());
    header.extend_from_slice(&16u16.to_le_bytes());
    header.extend_from_slice(b"data");
    header.extend_from_slice(&data_bytes.to_le_bytes());
    out.write_all(&header).map_err(|error| error.to_string())?;
    for frame in 0..frames {
        for channel in channels {
            let value = (channel[frame].clamp(-1.0, 1.0) * 32767.0).round() as i16;
            out.write_all(&value.to_le_bytes()).map_err(|error| error.to_string())?;
        }
    }
    out.flush().map_err(|error| error.to_string())?;
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(frequency: f64, rate: u32, seconds: f64) -> Vec<f32> {
        return (0..(f64::from(rate) * seconds) as usize)
            .map(|index| (2.0 * std::f64::consts::PI * frequency * index as f64 / f64::from(rate)).sin() as f32 * 0.5)
            .collect();
    }

    #[test]
    fn wav_round_trip_through_the_decoder() {
        let folder = std::env::temp_dir().join(format!("mm-parts-audio-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("tone.wav");
        let left = sine(440.0, 44100, 0.5);
        let right = sine(660.0, 44100, 0.5);
        write_wav(&path, 44100, &[&left, &right]).unwrap();
        let decoded = decode_file(&path).unwrap();
        assert_eq!(decoded.sample_rate, 44100);
        assert_eq!(decoded.channels.len(), 2);
        assert_eq!(decoded.channels[0].len(), left.len());
        let worst = left.iter().zip(&decoded.channels[0]).map(|(a, b)| (a - b).abs()).fold(0.0f32, f32::max);
        assert!(worst < 1e-4, "16-bit round trip off by {}", worst);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_file_that_is_no_recording_is_refused() {
        let folder = std::env::temp_dir().join(format!("mm-parts-bad-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("notes.mp3");
        std::fs::write(&path, b"not a recording at all").unwrap();
        assert!(decode_file(&path).is_err());
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn resampling_keeps_a_tone_and_drops_what_the_new_rate_cannot_hold() {
        let rate = 44100;
        let low = resample(&sine(440.0, rate, 1.0), rate, 22050);
        assert_eq!(low.len(), 22050);
        let expected = sine(440.0, 22050, 1.0);
        // Away from the edges the tone is the same tone
        let worst = low[200..21800].iter().zip(&expected[200..21800]).map(|(a, b)| (a - b).abs()).fold(0.0f32, f32::max);
        assert!(worst < 2e-3, "440 Hz off by {}", worst);
        // 15 kHz is above 22.05 kHz's Nyquist frequency, so it goes
        let gone = resample(&sine(15000.0, rate, 1.0), rate, 22050);
        let peak = gone[200..21800].iter().fold(0.0f32, |max, value| max.max(value.abs()));
        assert!(peak < 5e-3, "15 kHz left at {}", peak);
        // Up from 32 kHz too
        let up = resample(&sine(1000.0, 32000, 0.5), 32000, 44100);
        assert_eq!(up.len(), 22050);
    }

    #[test]
    fn level_is_relative_to_the_mix() {
        let mix = sine(440.0, 44100, 0.1);
        let quiet: Vec<f32> = mix.iter().map(|value| value * 0.01).collect();
        assert!((level_db(&quiet, &mix) + 40.0).abs() < 0.01);
        assert_eq!(level_db(&mix, &[0.0; 10]), -120.0);
    }
}
