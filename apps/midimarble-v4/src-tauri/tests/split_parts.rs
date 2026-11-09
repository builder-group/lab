//! Split into Parts end to end: the split helper (`<app binary> split …`, as the app runs it) on the committed clip of
//! Jingle Bells (`tests/fixtures/jingle-bells-split.mp3`, from `scripts/splitter/render-test-clip.ts`), its parts' notes
//! checked against the MIDI file's: a note counts when it starts within 50 ms of the MIDI's at the same pitch, and a drum
//! hit within 50 ms. On this clip the melody (Piano) scores F1 0.91, the bass 0.89 and the drums 0.98; the spike
//! measured 0.97, 0.95 and 0.99 over the whole song.
//!
//! Needs the splitter and ONNX Runtime, so it is ignored by default: `pnpm test:split`. The splitter is looked for in
//! `MIDIMARBLE_MODELS`, else the development app's models folder, where its first split downloads it; ONNX Runtime in
//! `src-tauri/resources/onnxruntime/` (`scripts/splitter/fetch-onnxruntime.sh`).

use serde_json::Value;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Stdio};

const TOLERANCE: f64 = 0.05;

fn manifest() -> PathBuf {
    return PathBuf::from(env!("CARGO_MANIFEST_DIR"));
}

fn models() -> PathBuf {
    if let Ok(path) = std::env::var("MIDIMARBLE_MODELS") {
        return PathBuf::from(path);
    }
    let home = std::env::var("HOME").expect("HOME is set");
    return PathBuf::from(home).join("Library/Application Support/group.builder.midimarble-v4.dev/models");
}

/// Onset F1 of found notes against expected ones, each matched once: `(time, pitch)`, pitch None for drum hits
fn f1(expected: &[(f64, Option<u64>)], found: &[(f64, Option<u64>)]) -> f64 {
    let mut used = vec![false; found.len()];
    let mut matched = 0;
    for (time, pitch) in expected {
        let best = found
            .iter()
            .enumerate()
            .filter(|(index, (other, other_pitch))| !used[*index] && (other - time).abs() <= TOLERANCE && (pitch.is_none() || other_pitch == pitch))
            .min_by(|a, b| (a.1 .0 - time).abs().total_cmp(&(b.1 .0 - time).abs()));
        if let Some((index, _)) = best {
            used[index] = true;
            matched += 1;
        }
    }
    if matched == 0 {
        return 0.0;
    }
    let precision = matched as f64 / found.len() as f64;
    let recall = matched as f64 / expected.len() as f64;
    return 2.0 * precision * recall / (precision + recall);
}

#[test]
#[ignore = "needs the splitter model and ONNX Runtime; pnpm test:split"]
fn splits_jingle_bells_into_parts_with_their_notes() {
    let runtime = manifest().join("resources/onnxruntime/libonnxruntime.dylib");
    assert!(runtime.is_file(), "ONNX Runtime is missing: run zsh scripts/splitter/fetch-onnxruntime.sh");
    assert!(models().join("htdemucs_6s.onnx").is_file(), "the splitter isn't in {}: set MIDIMARBLE_MODELS", models().display());
    let out = std::env::temp_dir().join(format!("mm-split-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&out);
    let clip = manifest().join("tests/fixtures/jingle-bells-split.mp3");
    let mut child = Command::new(env!("CARGO_BIN_EXE_midimarble-v4"))
        .arg("split")
        .arg("--input")
        .arg(&clip)
        .arg("--out")
        .arg(&out)
        .arg("--models")
        .arg(models())
        .arg("--runtime")
        .arg(&runtime)
        .arg("--basic-pitch")
        .arg(manifest().join("resources/basic-pitch/nmp.onnx"))
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let phases: Vec<Value> = BufReader::new(child.stdout.take().unwrap()).lines().map(|line| serde_json::from_str(&line.unwrap()).unwrap()).collect();
    assert!(child.wait().unwrap().success(), "the helper failed: {:?}", phases.last());
    let names: Vec<&str> = phases.iter().filter_map(|line| line["phase"].as_str()).collect();
    assert!(names.contains(&"split") && names.contains(&"notes"), "phases {:?}", names);
    assert_eq!(names.last(), Some(&"done"));

    let result: Value = serde_json::from_str(&std::fs::read_to_string(out.join("parts.json")).unwrap()).unwrap();
    let truth: Value = serde_json::from_str(&std::fs::read_to_string(manifest().join("tests/fixtures/jingle-bells-split.json")).unwrap()).unwrap();
    assert!((result["duration"].as_f64().unwrap() - truth["seconds"].as_f64().unwrap()).abs() < 0.05);
    let part = |id: &str| result["parts"].as_array().unwrap().iter().find(|part| part["id"] == id).unwrap().clone();
    let notes = |value: &Value| -> Vec<(f64, Option<u64>)> {
        return value.as_array().unwrap().iter().map(|note| (note["time"].as_f64().unwrap_or_else(|| note["start"].as_f64().unwrap()), note["pitch"].as_u64())).collect();
    };
    let ids: Vec<String> = result["parts"].as_array().unwrap().iter().map(|part| part["id"].as_str().unwrap().to_string()).collect();
    assert_eq!(ids, ["vocals", "drums", "bass", "guitar", "piano", "other"]);
    // Each part the clip has is kept as an M4A, a silent one not at all
    for id in &ids {
        let is_silent = part(id)["isSilent"].as_bool().unwrap();
        assert_eq!(out.join(format!("{}.m4a", id)).is_file(), !is_silent, "{}", id);
        assert_eq!(part(id)["audio"].as_str().is_some(), !is_silent, "{}", id);
        assert!(!out.join(format!("{}.wav", id)).exists());
    }

    // The clip has no singing and no guitar
    assert!(part("vocals")["isSilent"].as_bool().unwrap());
    let melody = f1(&notes(&truth["melody"]), &notes(&part("piano")["notes"]));
    let bass = f1(&notes(&truth["bass"]), &notes(&part("bass")["notes"]));
    let drum_truth: Vec<(f64, Option<u64>)> = truth["drums"].as_array().unwrap().iter().map(|time| (time.as_f64().unwrap(), None)).collect();
    let drums = f1(&drum_truth, &notes(&part("drums")["notes"]));
    eprintln!("melody F1 {:.3}, bass F1 {:.3}, drums F1 {:.3}, {:.1} s", melody, bass, drums, result["seconds"].as_f64().unwrap());
    assert!(melody >= 0.85, "melody F1 {}", melody);
    assert!(bass >= 0.85, "bass F1 {}", bass);
    assert!(drums >= 0.9, "drums F1 {}", drums);
    std::fs::remove_dir_all(&out).unwrap();
}
