//! ONNX Runtime, the one engine both models run on, on the CPU. The `ort` crate loads Microsoft's release library at run
//! time (`load-dynamic`) from the app's Frameworks folder, so a Cargo build downloads and links nothing, and only the split
//! helper's own process ever loads it.

use ort::environment::Environment;
use ort::session::builder::{AutoDevicePolicy, GraphOptimizationLevel};
use ort::session::Session;
use std::path::Path;
use std::sync::OnceLock;

static ENVIRONMENT: OnceLock<Environment> = OnceLock::new();

/// ONNX Runtime from the library at `dylib`, loaded once per process
pub fn environment(dylib: &Path) -> Result<Environment, String> {
    if let Some(environment) = ENVIRONMENT.get() {
        return Ok(environment.clone());
    }
    // Empty is the stand-in `build.rs` leaves until it is fetched
    if std::fs::metadata(dylib).map_or(true, |meta| meta.len() == 0) {
        return Err(format!("ONNX Runtime isn't in this build of MidiMarble ({})", dylib.display()));
    }
    let environment = ort::init_from(dylib)
        .map_err(|error| error.to_string())?
        .with_name("midimarble-split")
        .build()
        .map_err(|error| error.to_string())?;
    return Ok(ENVIRONMENT.get_or_init(|| environment).clone());
}

/// A model on `threads` CPU threads, with every graph optimization, which also turns the splitter's half-size weights
/// into full-size ones once at load. CPU only: `ort`'s default device policy adds Core ML on macOS, where Demucs comes
/// out as NaN and slower.
pub fn session(environment: &Environment, model: &Path, threads: usize) -> Result<Session, String> {
    let fail = |error: ort::Error<_>| error.to_string();
    return Session::builder(environment)
        .map_err(|error| error.to_string())?
        .with_auto_device(AutoDevicePolicy::PreferCPU)
        .map_err(fail)?
        .with_optimization_level(GraphOptimizationLevel::All)
        .map_err(fail)?
        .with_intra_threads(threads)
        .map_err(fail)?
        .with_inter_threads(1)
        .map_err(fail)?
        .with_memory_pattern(false)
        .map_err(fail)?
        .commit_from_file(model)
        .map_err(|error| error.to_string());
}

/// Half the Mac's cores, 2 to 4, so the app, the live run and Blender keep the rest
pub fn threads() -> usize {
    let cores = std::thread::available_parallelism().map(usize::from).unwrap_or(4);
    return (cores / 2).clamp(2, 4);
}
