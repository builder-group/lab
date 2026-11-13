//! Split into Parts: a recording into vocals, drums, bass, guitar, piano and other, with each part's notes. Meta's Demucs
//! splits and Spotify's Basic Pitch finds the notes, both on ONNX Runtime, in a helper process (`split.rs`).

pub mod audio;
pub mod basic_pitch;
pub mod cleanup;
pub mod commands;
pub mod demucs;
pub mod encode;
pub mod job;
pub mod model;
pub mod onsets;
pub mod runtime;
pub mod split;
pub mod stft;

pub use job::PartsState;
