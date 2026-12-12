//! The command table: every command and event between Rust and the window, listed once.
//!
//! A command is a plain function in the module that owns it, marked `#[tauri::command]` and `#[specta::specta]`, so
//! Rust tests and `kioku mcp` call it like any other function. From this table come the Tauri handler (`app/mod.rs`),
//! the TypeScript bindings in `src/environment/host/bindings.gen.ts` and, in debug builds, the dev bridge's routes
//! (`bridge.rs`). `cargo test export_bindings` writes the bindings and fails when they were stale.

use crate::app::{closing, menu, window};
use crate::common::error::KiokuError;
use crate::modules::files::watcher::{AppsChanged, VersionsChanged};
use crate::modules::files::FilesChanged;
use crate::modules::import::ImportProgress;
use crate::modules::index::IndexProgress;
use crate::modules::sync::remote::BackupProgress;
use crate::modules::{
    agents, apps, changes, database, device_settings, files, history, import, index, link_previews,
    markdown, pages, sync, templates, trash, workspace,
};
use std::panic::AssertUnwindSafe;
use std::sync::Arc;
use tauri::ipc::Invoke;
use tauri_specta::collect_events;

macro_rules! commands {
    ($($($segment:ident)::+),* $(,)?) => {
        fn commands() -> tauri_specta::Commands<tauri::Wry> {
            return tauri_specta::collect_commands![$($($segment)::+),*];
        }

        /// Every command with its arguments' names, for the dev bridge
        #[cfg(debug_assertions)]
        pub fn routes() -> Vec<super::bridge::Route> {
            let functions = specta::function::collect_functions![$($($segment)::+),*](
                &mut specta::Types::default(),
            );
            let calls = vec![$(super::bridge::call($($segment)::+)),*];
            return functions.iter().zip(calls).map(super::bridge::Route::new).collect();
        }
    };
}

commands![
    workspace::commands::launch_workspace,
    workspace::commands::folder_exists,
    workspace::commands::tour_folder,
    workspace::commands::workspace_glimpse,
    workspace::commands::open_workspace,
    workspace::commands::own_page_count,
    pages::commands::file_entries,
    files::commands::read_text,
    files::commands::media_path,
    files::commands::file_size,
    pages::commands::write_text,
    pages::commands::restore_text,
    pages::commands::save_page,
    pages::commands::copy_file,
    // The browser build's way to add an image: it can't hand over a path, so it sends the file's bytes
    pages::commands::add_file,
    pages::commands::create_page,
    link_previews::commands::link_preview,
    link_previews::commands::video_player_origin,
    link_previews::commands::web_pdf,
    link_previews::commands::refuses_frames,
    pages::commands::create_database,
    pages::commands::table_to_database,
    pages::commands::duplicate_path,
    pages::commands::remove_path,
    pages::commands::retitle_page,
    pages::commands::name_by_title,
    pages::commands::rename_path,
    pages::commands::move_path,
    pages::commands::place_path,
    pages::commands::resolve_links,
    pages::commands::backlinks,
    pages::commands::with_link_pointed,
    pages::commands::read_embed,
    pages::commands::page_glimpse,
    pages::commands::shown_in,
    pages::commands::anchor_block,
    pages::commands::sync_blocks,
    pages::commands::unsync_block,
    pages::commands::delete_original,
    pages::commands::move_blocks,
    pages::commands::set_properties,
    pages::commands::with_properties,
    pages::commands::read_page_file,
    pages::commands::read_page,
    pages::commands::read_settings,
    pages::commands::describe_settings_change,
    pages::commands::set_favorite,
    pages::commands::set_workspace_name,
    pages::commands::set_property_type,
    changes::commands::changes,
    changes::commands::revert_change,
    changes::commands::bring_back,
    changes::commands::discard_change,
    changes::commands::undo_discard,
    changes::commands::discard_rename,
    changes::commands::discard_all,
    changes::commands::undo_discard_all,
    changes::commands::change_parts,
    changes::commands::read_change_text,
    changes::commands::split_texts,
    changes::commands::discard_parts,
    trash::commands::trash_items,
    trash::commands::restore_from_trash,
    trash::commands::delete_forever,
    history::commands::read_blob,
    history::commands::set_author_name,
    history::commands::make_version,
    history::commands::version_message,
    history::commands::version_on_close,
    history::commands::branches,
    history::commands::switch_branch,
    history::commands::versions,
    history::commands::version,
    sync::commands::file_size_for_backup,
    sync::commands::sync_status,
    sync::commands::connect_backup,
    sync::commands::stop_connecting,
    sync::commands::stop_backup,
    sync::commands::sync,
    sync::commands::sync_conflicts,
    sync::commands::conflict_draft,
    sync::commands::resolve_conflicts,
    history::commands::last_edit,
    history::commands::page_created,
    history::commands::block_edit,
    database::commands::read_database,
    database::commands::read_databases,
    database::commands::find_databases,
    database::commands::check_database,
    database::commands::query_rows,
    database::commands::query_rows_many,
    database::commands::place_rows,
    database::commands::view_queries,
    database::commands::new_row_values,
    database::commands::card_previews,
    database::commands::link_row,
    database::commands::rename_property,
    database::commands::rename_option,
    database::commands::edit_database,
    database::commands::with_view_block,
    database::commands::edit_embedded_view,
    database::commands::read_view_block,
    apps::commands::list_apps,
    apps::commands::allow_app,
    apps::commands::connect_app_database,
    apps::commands::set_app_on,
    apps::commands::app_frame_url,
    apps::commands::app_fetch,
    database::commands::read_app_block,
    database::commands::app_uses,
    apps::commands::with_app_block,
    database::commands::fitting_databases,
    apps::commands::read_app_view_settings,
    apps::commands::create_app_database,
    apps::commands::app_log,
    apps::commands::set_app_secret,
    apps::commands::set_app_setting,
    apps::commands::set_up_app_job,
    apps::commands::set_app_job_on,
    apps::commands::due_app_jobs,
    apps::commands::app_jobs_for_change,
    apps::commands::start_app_job,
    apps::commands::finish_app_job,
    apps::commands::app_write,
    apps::commands::read_app_package,
    apps::commands::add_app_package,
    templates::commands::create_from_template,
    templates::commands::start_from_template,
    templates::commands::run_repeats,
    templates::commands::database_templates,
    index::commands::search,
    pages::commands::page_icons,
    pages::commands::page_titles,
    pages::commands::shown_title,
    index::commands::pages_by_edit,
    markdown::commands::parse_page,
    markdown::commands::serialize_page,
    markdown::commands::read_property_texts,
    markdown::commands::write_property_text,
    agents::commands::connect_agent,
    agents::commands::agent_setup,
    agents::commands::agents_seen,
    import::commands::notion_export_import,
    import::notion_api::commands::notion_api_status,
    import::notion_api::commands::notion_api_save_secret,
    import::notion_api::commands::notion_api_import,
    import::notion_api::commands::notion_api_stop,
    import::notion_api::commands::notion_api_start_over,
    closing::closing_flushed,
    menu::reveal_in_finder,
    menu::reveal_workspace,
    menu::reveal_logs,
    menu::open_file,
    menu::open_url,
    menu::set_menu_state,
    window::window_settings,
    window::log_window_error,
    device_settings::commands::device_settings,
    device_settings::commands::set_device_setting,
];

/// The commands that run on the main thread, in the order the window calls them, such as `version_on_close`. Every
/// other runs on a thread of its own, so a slow one never holds up the window or another call.
const IN_ORDER: [&str; 8] = [
    "window_settings",
    "closing_flushed",
    "device_settings",
    "set_device_setting",
    "launch_workspace",
    "version_on_close",
    "video_player_origin",
    "notion_api_stop",
];

/// The table's handler, or another one, such as for commands with a raw body
pub type Handler = Arc<dyn Fn(Invoke) -> bool + Send + Sync>;

/// Answers `invoke` through `handler`, on the main thread for a command in `IN_ORDER` and on one of its own for
/// every other. A command that panics, a bug, answers the window with an error rather than leaving its call waiting
/// for good.
pub fn answer(handler: Handler, invoke: Invoke) -> bool {
    if IN_ORDER.contains(&invoke.message.command()) {
        return guarded(&*handler, invoke);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let resolver = invoke.resolver.clone();
        let command = invoke.message.command().to_string();
        if !guarded(&*handler, invoke) {
            resolver.reject(KiokuError::invalid(format!("No command {command}")));
        }
    });
    return true;
}

/// Runs `handler` on `invoke`, rejecting the call when the command panics
fn guarded(handler: &(dyn Fn(Invoke) -> bool + Send + Sync), invoke: Invoke) -> bool {
    let resolver = invoke.resolver.clone();
    return catch_bug(|| handler(invoke), || resolver.reject(KiokuError::bug()));
}

/// `run`'s answer, or after `on_bug` `true` when it panics
fn catch_bug(run: impl FnOnce() -> bool, on_bug: impl FnOnce()) -> bool {
    return std::panic::catch_unwind(AssertUnwindSafe(run)).unwrap_or_else(|_| {
        on_bug();
        return true;
    });
}

/// The commands and events, for the Tauri handler and the bindings
pub fn builder() -> tauri_specta::Builder<tauri::Wry> {
    return tauri_specta::Builder::<tauri::Wry>::new()
        .commands(commands())
        .events(collect_events![
            ImportProgress,
            IndexProgress,
            BackupProgress,
            FilesChanged,
            VersionsChanged,
            AppsChanged,
            closing::AppClosing,
            menu::AppMenu,
            device_settings::commands::DeviceSettingChanged
        ])
        // What each property type takes in a view: its filter conditions, calculations and grouping
        .constant("PROPERTY_TYPE_RULES", database::property_types::rules())
        // Lists both runtimes read, so the window offers what Rust takes: the relative dates of a date filter, the
        // app menu's shortcuts for the browser build, and the names of the workspace format's own files
        .constant("WINDOWS", database::dates::WINDOWS)
        .constant("RELATIVE_DAYS", database::dates::RELATIVE_DAYS)
        .constant("MENU_SHORTCUTS", menu::shortcuts())
        // How the links a page may open start, which the window draws as links and `open_url` opens
        .constant("OPENABLE_LINKS", menu::OPENABLE_LINKS)
        .constant("DATABASE_FILE", kioku_format::layout::DATABASE_FILE)
        .constant("SETTINGS_FILE", kioku_format::layout::SETTINGS_FILE)
        .constant("TEMPLATE_FOLDER", kioku_format::layout::TEMPLATE_FOLDER)
        // The property types a page outside a database can have, which the window offers
        .constant("PLAIN_TYPES", database::definition::PropertyType::PLAIN)
        // The colors an option's `color:` takes, which the window offers
        .constant("OPTION_COLORS", kioku_format::database::OptionColor::ALL)
        // A page's frontmatter keys that aren't its properties, such as `title` and `icon`, and the two that are its
        // own settings, Full width and Lock page
        .constant("PAGE_OWN_KEYS", kioku_format::frontmatter::OWN_KEYS)
        .constant("FULL_WIDTH_KEY", kioku_format::frontmatter::FULL_WIDTH_KEY)
        .constant("LOCKED_KEY", kioku_format::frontmatter::LOCKED_KEY)
        // The report a Notion import writes, which search leaves out
        .constant("IMPORT_REPORT", import::report_page())
        // The title's column, as a view, filter and formula names it
        .constant("TITLE", kioku_format::title::TITLE_KEY)
        // A filter's value for the page showing a view
        .constant("THIS_PAGE", kioku_format::views::THIS_PAGE)
        // What a date mention in a template holds for the day a page is made from it
        .constant("TEMPLATE_TODAY", kioku_markdown::TEMPLATE_TODAY)
        // The layouts a view can have, which the window has one layout for each of
        .constant("VIEW_TYPES", kioku_format::views::ViewType::ALL)
        // Every command answers with a `Result` whose error is a `KiokuError`. The window's `typedError` turns it into
        // a thrown `CommandError`, see `src/environment/host/errors.ts`, the one place an error's shape meets the
        // window.
        .typed_error_impl("import { typedError } from './errors';")
        // Note: the large integers are Unix seconds, line and byte counts and request ids, all far inside the range
        // JavaScript numbers hold exactly
        .dangerously_cast_bigints_to_number()
        // One type per Rust type: the window reads what Rust writes, and what it sends Rust reads leniently
        .disable_serde_phases();
}

#[cfg(test)]
mod tests {
    use specta_typescript::Typescript;
    use std::path::Path;

    #[test]
    fn a_command_that_panics_is_answered() {
        let mut answered = false;
        assert!(super::catch_bug(|| panic!("a bug"), || answered = true));
        assert!(answered);
        assert!(!super::catch_bug(|| false, || unreachable!()));
    }

    #[test]
    fn every_command_run_in_order_is_one() {
        let names: Vec<String> = super::routes()
            .iter()
            .map(|r| r.name().to_string())
            .collect();
        for name in super::IN_ORDER {
            assert!(names.iter().any(|n| n == name), "{name}");
        }
    }

    /// Written beside and compared first, so the file is touched only when it changes: Vite reloads every window
    /// that imports it, which made e2e tests running beside `cargo test` fail at random
    #[test]
    fn export_bindings() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/environment/host/bindings.gen.ts");
        let fresh = std::env::temp_dir().join(format!("kioku-bindings-{}.ts", std::process::id()));
        super::builder()
            .export(Typescript::default(), &fresh)
            .expect("Exports the bindings");
        let after = std::fs::read_to_string(&fresh).unwrap();
        let _ = std::fs::remove_file(&fresh);
        let before = std::fs::read_to_string(&path).unwrap_or_default();
        if before != after {
            std::fs::write(&path, &after).unwrap();
        }
        assert!(
            before == after,
            "src/environment/host/bindings.gen.ts was stale and is now written again; commit it"
        );
    }
}
