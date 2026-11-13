//! The split helper: `<app binary> split …` in a process of its own, which the app starts for one recording and ends to
//! stop it. It gets the splitter, decodes the recording, splits it into six parts, keeps each part the recording has as an
//! M4A (`encode.rs`), finds the notes of each melodic part and the hits of the drums, and writes `parts.json`, reporting
//! how far it is as JSON lines on stdout.
//! A process of its own lets Stop end it at once and hand back all its memory, keeps ONNX Runtime and its threads out of
//! the app, and a crash in native code can't take the window with it.

use super::basic_pitch::{self, Transcriber};
use super::cleanup::{clean_notes, Keep};
use super::{audio, demucs, encode, model, onsets, runtime};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;

pub const RESULT_FILE: &str = "parts.json";
/// A part this far under the mix is silence the splitter left there
pub const SILENT_DB: f64 = -35.0;
/// Display order, as Logic's Stem Splitter lists its parts, with each part's name and whether its notes are pitched
const PARTS: [(&str, &str, PartKind); 6] = [
    ("vocals", "Vocals", PartKind::Melodic),
    ("drums", "Drums", PartKind::Drums),
    ("bass", "Bass", PartKind::Melodic),
    ("guitar", "Guitar", PartKind::Melodic),
    ("piano", "Piano", PartKind::Melodic),
    ("other", "Other", PartKind::Melodic),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PartKind {
    Melodic,
    Drums,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitResult {
    pub source_sha256: String,
    pub model_sha256: String,
    /// Seconds of the recording
    pub duration: f64,
    /// Seconds the split took
    pub seconds: f64,
    pub parts: Vec<SplitPart>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitPart {
    pub id: String,
    pub name: String,
    pub kind: PartKind,
    /// The part's M4A, beside `parts.json`; none for a silent part
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio: Option<String>,
    pub level_db: f64,
    pub is_silent: bool,
    pub notes: Vec<SplitNote>,
}

/// A note in seconds from the recording's start; a drum hit has no pitch
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitNote {
    pub time: f64,
    pub duration: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pitch: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub velocity: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Progress {
    Download { received: u64, total: u64 },
    Split { done: usize, total: usize },
    Notes { done: usize, total: usize },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SplitErrorKind {
    /// The splitter couldn't be downloaded
    Download,
    /// ONNX Runtime or a model didn't load
    Engine,
    /// The recording couldn't be read
    Read,
    /// Splitting or writing went wrong
    Split,
}

#[derive(Debug, Clone, Serialize)]
pub struct SplitError {
    pub kind: SplitErrorKind,
    pub message: String,
}

impl SplitError {
    fn new(kind: SplitErrorKind, message: impl Into<String>) -> Self {
        return Self { kind, message: message.into() };
    }
}

pub struct SplitRequest {
    pub input: PathBuf,
    pub out_dir: PathBuf,
    pub models: PathBuf,
    pub runtime: PathBuf,
    pub basic_pitch: PathBuf,
    pub url: Option<String>,
    pub threads: usize,
}

pub fn run(request: &SplitRequest, report: &mut dyn FnMut(Progress)) -> Result<SplitResult, SplitError> {
    let started = Instant::now();
    let splitter = model::ensure_splitter(&request.models, request.url.as_deref(), |received, total| report(Progress::Download { received, total }))
        .map_err(|error| SplitError::new(SplitErrorKind::Download, error.to_string()))?;
    let source_sha256 = model::sha256_file(&request.input).map_err(|error| SplitError::new(SplitErrorKind::Read, error))?;
    let decoded = audio::decode_file(&request.input).map_err(|error| SplitError::new(SplitErrorKind::Read, error))?;
    let duration = decoded.duration();
    let [left, right] = audio::stereo(&decoded).map(|channel| audio::resample(&channel, decoded.sample_rate, demucs::SAMPLE_RATE));
    drop(decoded);
    let environment = runtime::environment(&request.runtime).map_err(|error| SplitError::new(SplitErrorKind::Engine, error))?;
    let mut separator = demucs::Separator::new(&environment, &splitter, request.threads).map_err(|error| SplitError::new(SplitErrorKind::Engine, error))?;
    let separated = separator
        .separate(&left, &right, |done, total| report(Progress::Split { done, total }))
        .map_err(|error| SplitError::new(SplitErrorKind::Split, error))?;
    // The splitter's weights go before the note finder loads
    drop(separator);
    let mix = audio::mono(&left, &right);
    drop((left, right));
    let mut transcriber = Transcriber::new(&environment, &request.basic_pitch, request.threads).map_err(|error| SplitError::new(SplitErrorKind::Engine, error))?;
    std::fs::create_dir_all(&request.out_dir).map_err(|error| SplitError::new(SplitErrorKind::Split, error.to_string()))?;
    let mut parts = Vec::with_capacity(PARTS.len());
    for (index, (id, name, kind)) in PARTS.iter().enumerate() {
        let source = demucs::SOURCES.iter().position(|source| source == id).expect("every part is one of the model's sources");
        let [part_left, part_right] = &separated[source];
        let mono = audio::mono(part_left, part_right);
        let level_db = audio::level_db(&mono, &mix);
        let is_silent = level_db < SILENT_DB;
        // A silent part is left out, so the project keeps only what plays
        let file = if is_silent {
            None
        } else {
            let file = format!("{}.{}", id, encode::PART_EXTENSION);
            let wav = request.out_dir.join(format!("{}.wav", id));
            audio::write_wav(&wav, demucs::SAMPLE_RATE, &[part_left, part_right]).map_err(|error| SplitError::new(SplitErrorKind::Split, error))?;
            let encoded = encode::encode_part(&wav, &request.out_dir.join(&file));
            let _ = std::fs::remove_file(&wav);
            encoded.map_err(|error| SplitError::new(SplitErrorKind::Split, error))?;
            Some(file)
        };
        let notes = if is_silent {
            Vec::new()
        } else if *kind == PartKind::Drums {
            onsets::detect_hits(&mono, demucs::SAMPLE_RATE).into_iter().map(|time| SplitNote { time: round(time), duration: 0.0, pitch: None, velocity: None }).collect()
        } else {
            let low = audio::resample(&mono, demucs::SAMPLE_RATE, basic_pitch::SAMPLE_RATE);
            let heard = transcriber.transcribe(&low).map_err(|error| SplitError::new(SplitErrorKind::Split, error))?;
            let keep = if *id == "bass" { Keep::Bottom } else { Keep::Top };
            clean_notes(&heard, keep)
                .into_iter()
                .map(|note| SplitNote { time: round(note.start), duration: round(note.end - note.start), pitch: Some(note.pitch), velocity: Some((note.amplitude * 1000.0).round() / 1000.0) })
                .collect()
        };
        parts.push(SplitPart { id: id.to_string(), name: name.to_string(), kind: *kind, audio: file, level_db: (level_db * 10.0).round() / 10.0, is_silent, notes });
        report(Progress::Notes { done: index + 1, total: PARTS.len() });
    }
    let result = SplitResult { source_sha256, model_sha256: model::SPLITTER_SHA256.to_string(), duration, seconds: started.elapsed().as_secs_f64(), parts };
    write_result(&request.out_dir, &result).map_err(|error| SplitError::new(SplitErrorKind::Split, error))?;
    return Ok(result);
}

fn round(seconds: f64) -> f64 {
    return (seconds * 10_000.0).round() / 10_000.0;
}

/// Written last and whole, so a folder with `parts.json` holds a finished split
fn write_result(folder: &Path, result: &SplitResult) -> Result<(), String> {
    let json = serde_json::to_string(result).map_err(|error| error.to_string())?;
    let partial = folder.join(format!("{}.part", RESULT_FILE));
    std::fs::write(&partial, json).map_err(|error| error.to_string())?;
    return std::fs::rename(partial, folder.join(RESULT_FILE)).map_err(|error| error.to_string());
}

/// A finished split of this recording by this splitter, if the folder holds one
pub fn read_result(folder: &Path, source_sha256: &str) -> Option<SplitResult> {
    let json = std::fs::read_to_string(folder.join(RESULT_FILE)).ok()?;
    let result: SplitResult = serde_json::from_str(&json).ok()?;
    return (result.source_sha256 == source_sha256 && result.model_sha256 == model::SPLITTER_SHA256).then_some(result);
}

/// `split --input <recording> --out <folder> --models <folder> --runtime <dylib> --basic-pitch <onnx> [--url <url>]`.
/// Prints one JSON line per step: `{"phase":"download"|"split"|"notes",…}`, then `{"phase":"done"}` or
/// `{"phase":"error","kind":…,"message":…}`. Returns the exit code.
pub fn run_cli(args: &[String]) -> i32 {
    // Background work: the window, the live run and Blender come first
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, 0, 10);
    }
    let value = |name: &str| args.iter().position(|arg| arg == name).and_then(|index| args.get(index + 1)).cloned();
    let required = |name: &str| value(name).map(PathBuf::from).ok_or_else(|| format!("{} is missing", name));
    let request = (|| -> Result<SplitRequest, String> {
        return Ok(SplitRequest {
            input: required("--input")?,
            out_dir: required("--out")?,
            models: required("--models")?,
            runtime: required("--runtime")?,
            basic_pitch: required("--basic-pitch")?,
            url: value("--url").or_else(model::splitter_url),
            threads: value("--threads").and_then(|threads| threads.parse().ok()).unwrap_or_else(runtime::threads),
        });
    })();
    let mut out = std::io::stdout();
    let mut say = |line: serde_json::Value| {
        let _ = writeln!(out, "{}", line);
        let _ = out.flush();
    };
    let request = match request {
        Ok(request) => request,
        Err(message) => {
            say(serde_json::json!({ "phase": "error", "kind": "split", "message": message }));
            return 2;
        }
    };
    let mut report = |progress: Progress| say(serde_json::to_value(progress).unwrap_or_default());
    let outcome = run(&request, &mut report);
    let mut out = std::io::stdout();
    return match outcome {
        Ok(_) => {
            let _ = writeln!(out, "{}", serde_json::json!({ "phase": "done" }));
            0
        }
        Err(error) => {
            let _ = writeln!(out, "{}", serde_json::json!({ "phase": "error", "kind": error.kind, "message": error.message }));
            1
        }
    };
}
