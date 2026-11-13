//! A part's audio as the project keeps it: AAC in an M4A file, about 1.2 MB a minute, where a 16-bit WAV takes 10.6 MB.
//! macOS encodes it with its own AAC encoder through `afconvert`, so the app ships none; WebKit plays it and `symphonia`
//! reads it. The file says how many samples the encoder put in front (`iTunSMPB`), so a part plays from the same sample as
//! the mix.

use std::path::{Path, PathBuf};
use std::process::Command;

/// Bits a second for a stereo part: transparent for one instrument, and six parts of a 3-minute song come to about 22 MB
pub const PART_BIT_RATE: u32 = 160_000;
pub const PART_EXTENSION: &str = "m4a";
const AFCONVERT: &str = "/usr/bin/afconvert";

/// Encodes a WAV into an M4A at `out`, written beside it first and renamed, so a file at `out` is always whole
pub fn encode_part(wav: &Path, out: &Path) -> Result<(), String> {
    let partial = PathBuf::from(format!("{}.part", out.display()));
    let output = Command::new(AFCONVERT)
        .arg("-f")
        .arg("m4af")
        .arg("-d")
        .arg("aac")
        .arg("-b")
        .arg(PART_BIT_RATE.to_string())
        // The encoder's best quality: a little slower, the same size
        .arg("-q")
        .arg("127")
        .arg(wav)
        .arg(&partial)
        .output()
        .map_err(|error| format!("The part couldn't be compressed: {}", error))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(&partial);
        return Err(format!("The part couldn't be compressed: {}", String::from_utf8_lossy(&output.stderr).trim()));
    }
    return std::fs::rename(&partial, out).map_err(|error| error.to_string());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::parts::audio;

    #[test]
    fn a_part_comes_back_from_its_m4a_the_same_length_and_far_smaller() {
        let folder = std::env::temp_dir().join(format!("mm-parts-encode-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        let rate = 44_100;
        // 3 s of a 440 Hz tone with a click at 1 s, in both channels
        let mut samples: Vec<f32> = (0..rate * 3).map(|index| 0.3 * (index as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin()).collect();
        for sample in &mut samples[rate as usize..rate as usize + 64] {
            *sample = 0.9;
        }
        let wav = folder.join("piano.wav");
        let m4a = folder.join("piano.m4a");
        audio::write_wav(&wav, rate, &[&samples, &samples]).unwrap();
        encode_part(&wav, &m4a).unwrap();
        assert!(!folder.join("piano.m4a.part").exists());
        let wav_bytes = std::fs::metadata(&wav).unwrap().len();
        let m4a_bytes = std::fs::metadata(&m4a).unwrap().len();
        assert!(m4a_bytes * 5 < wav_bytes, "{} bytes against {}", m4a_bytes, wav_bytes);
        let decoded = audio::decode_file(&m4a).unwrap();
        assert_eq!(decoded.channels.len(), 2);
        // `symphonia` keeps the encoder's 2112 samples of lead-in and the last frame's padding, which the file's
        // `iTunSMPB` names and WebKit leaves out when the app plays it
        assert!(decoded.duration() >= 3.0 && decoded.duration() < 3.1, "{} s", decoded.duration());
        let bytes = std::fs::read(&m4a).unwrap();
        assert!(bytes.windows(8).any(|window| window == b"iTunSMPB"));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_wav_that_isnt_there_says_so() {
        let missing = std::env::temp_dir().join("mm-parts-encode-missing.wav");
        assert!(encode_part(&missing, &missing.with_extension("m4a")).is_err());
    }
}
