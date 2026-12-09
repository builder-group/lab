//! What the system's settings say about how the window should look, beyond its theme, which the web view knows.
//!
//! macOS's Appearance › Sidebar icon size, `NSTableViewDefaultSizeMode` in the global domain, sets the rows, labels
//! and icons of every sidebar: 1 Small, 2 Medium, 3 Large, unset Medium. The window follows it, see
//! docs/components.md. Off macOS it is Medium.

use serde::Serialize;

/// The Mac's sidebar size
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum SidebarSize {
    Small,
    Medium,
    Large,
}

/// `KIOKU_SIDEBAR_SIZE`, `small`, `medium` or `large`, gives one run its own size, as the `-NSTableViewDefaultSizeMode`
/// launch argument gives a native app, so the tests and captures never read or touch the Mac's own setting
const OVERRIDE: &str = "KIOKU_SIDEBAR_SIZE";

/// The sidebar size this run follows: the override, else the Mac's setting, read again on every call, since a person
/// may change it while the app runs
pub fn sidebar_size() -> SidebarSize {
    if let Some(size) = std::env::var(OVERRIDE).ok().and_then(|v| named(&v)) {
        return size;
    }
    return from_mode(size_mode());
}

/// AppKit's `NSTableViewRowSizeStyle` numbers, which the setting stores; anything else, or none, is Medium
fn from_mode(mode: Option<i64>) -> SidebarSize {
    return match mode {
        Some(1) => SidebarSize::Small,
        Some(3) => SidebarSize::Large,
        _ => SidebarSize::Medium,
    };
}

fn named(name: &str) -> Option<SidebarSize> {
    return match name.trim() {
        "small" => Some(SidebarSize::Small),
        "medium" => Some(SidebarSize::Medium),
        "large" => Some(SidebarSize::Large),
        _ => None,
    };
}

/// The setting's number, read through CFPreferences, whose search list for the app's own domain ends in the global one,
/// where System Settings writes it
#[cfg(target_os = "macos")]
fn size_mode() -> Option<i64> {
    use core_foundation::base::TCFType;
    use core_foundation::string::CFString;
    use core_foundation_sys::preferences::{
        kCFPreferencesCurrentApplication, CFPreferencesGetAppIntegerValue,
    };

    let key = CFString::from_static_string("NSTableViewDefaultSizeMode");
    let mut is_valid: u8 = 0;
    // SAFETY: `key` lives across the call, the application constant is CoreFoundation's own, and `is_valid` is a
    // Boolean the call writes
    let value = unsafe {
        CFPreferencesGetAppIntegerValue(
            key.as_concrete_TypeRef(),
            kCFPreferencesCurrentApplication,
            &mut is_valid,
        )
    };
    return (is_valid != 0).then_some(value as i64);
}

#[cfg(not(target_os = "macos"))]
fn size_mode() -> Option<i64> {
    return None;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_the_macs_numbers_to_sizes_and_anything_else_to_medium() {
        assert_eq!(from_mode(Some(1)), SidebarSize::Small);
        assert_eq!(from_mode(Some(2)), SidebarSize::Medium);
        assert_eq!(from_mode(Some(3)), SidebarSize::Large);
        for other in [None, Some(0), Some(4), Some(-1)] {
            assert_eq!(from_mode(other), SidebarSize::Medium, "{other:?}");
        }
        assert_eq!(named(" large "), Some(SidebarSize::Large));
        assert_eq!(named("huge"), None);
    }
}
