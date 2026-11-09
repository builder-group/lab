use std::path::Path;

/// ONNX Runtime, which Split into Parts loads at run time, is fetched by `scripts/splitter/fetch-onnxruntime.sh` (as
/// `tauri build` does first) and bundled into the app's Frameworks. Until it is, an empty stand-in keeps every other
/// build and test working; a split then says ONNX Runtime is missing from this build.
const ONNXRUNTIME: &str = "resources/onnxruntime/libonnxruntime.dylib";

fn main() {
    let runtime = Path::new(ONNXRUNTIME);
    if !runtime.exists() {
        std::fs::create_dir_all(runtime.parent().expect("a folder")).expect("resources/onnxruntime can be made");
        std::fs::write(runtime, b"").expect("the stand-in can be written");
        println!("cargo:warning=ONNX Runtime isn't fetched yet, so Split into Parts won't run in this build: zsh scripts/splitter/fetch-onnxruntime.sh");
    }
    println!("cargo:rerun-if-changed={}", ONNXRUNTIME);
    tauri_build::build()
}
