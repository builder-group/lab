//! Every command the window calls, gathered from the modules that own them. Each is a plain function, so the Tauri
//! wrappers in `ipc.rs`, the dev bridge in `bridge.rs` and the Rust tests run the same code.

pub use crate::environment::workspace::{launch_workspace, open_workspace};
pub use crate::modules::agents::commands::{agent_setup, connect_agent};
pub use crate::modules::changes::commands::{
    changes, discard_change, discard_parts, keep_changes, revert_change, undo_change,
    DiscardedPart, ReviewedChange,
};
pub use crate::modules::database::commands::{link_row, query_rows};
// Only the bridge calls `add_file`: the browser can't hand over a path, so it sends the file's bytes
#[cfg(debug_assertions)]
pub use crate::modules::files::commands::add_file;
pub use crate::modules::files::commands::{
    copy_file, list_files, read_text, save_page, write_text,
};
pub use crate::modules::history::commands::{
    block_edit, branches, last_edit, make_version, read_blob, save_version, set_remote,
    switch_branch, sync, sync_status, version_message, version_on_close, versions,
};
pub use crate::modules::import::commands::import_notion;
pub use crate::modules::index::commands::{page_icons, search};
pub use crate::modules::pages::commands::{remove_path, rename_path};
