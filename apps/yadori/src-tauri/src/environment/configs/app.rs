pub struct AppConfig;

impl AppConfig {
    pub fn app_name() -> &'static str {
        return "Yadori";
    }

    /// Also used headless, for the identifier and where packs are
    pub fn tauri_context() -> tauri::Context<tauri::Wry> {
        return tauri::generate_context!();
    }
}
