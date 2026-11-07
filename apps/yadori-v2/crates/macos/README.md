# `yadori-v2-macos`

AppKit calls the Tauri host needs and Tauri doesn't offer, in Swift behind a small Rust FFI (`src/lib.rs`):

- the window's glass material, where macOS has it
- the document's path and edited state on the window, and Open Recent
- holding Quit and system shutdown while there's unsaved work, through `applicationShouldTerminate`
- opening a link in the person's browser
