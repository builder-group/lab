mod app;
mod environment;
mod modules;

pub use modules::cli;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    app::run();
}

/// Opens the app on a file, as `yadori van.yadori`
pub fn run_with_file(path: std::path::PathBuf) {
    app::document::set_launch_file(path);
    app::run();
}
