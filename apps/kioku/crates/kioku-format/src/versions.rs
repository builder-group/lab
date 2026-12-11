//! The format's version, by the format spec's "Versions".
//!
//! One version covers a whole workspace, its pages and databases alike: `format: 1` in its `kioku.yaml`. A workspace
//! without one is in version 1. One in a version this build doesn't know is read as well as it can be and never
//! written, see [`is_newer`].
//!
//! ```
//! use kioku_format::versions;
//!
//! assert_eq!(versions::line(), "format: 1\n");
//! assert!(!versions::is_newer("name: Garden\n"));
//! assert!(versions::is_newer("format: 2\nname: Garden\n"));
//! ```

use crate::yaml;
use yaml_rust2::Yaml;

/// The version's key, first in `kioku.yaml`
pub const KEY: &str = "format";

/// The version this build reads and writes
pub const CURRENT: i64 = 1;

/// The line a new `kioku.yaml` starts with, `format: 1`
#[must_use]
pub fn line() -> String {
    format!("{KEY}: {CURRENT}\n")
}

/// Whether the text of a `kioku.yaml` names a version this build doesn't know: a higher number, or a value that is no
/// version it ever had. Text that doesn't read as YAML names none.
#[must_use]
pub fn is_newer(settings: &str) -> bool {
    let Ok(Some(settings)) = yaml::first(settings) else {
        return false;
    };
    match &settings[KEY] {
        Yaml::BadValue | Yaml::Null => false,
        Yaml::Integer(version) => !(1..=CURRENT).contains(version),
        _ => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_this_build_doesnt_know_is_newer_and_none_is_version_1() {
        for known in ["", "name: Garden\n", "format: 1\n", "format:\n", "a: [b\n"] {
            assert!(!is_newer(known), "{known}");
        }
        for newer in [
            "format: 2\n",
            "name: Garden\nformat: 12\n",
            "format: 2-beta\n",
        ] {
            assert!(is_newer(newer), "{newer}");
        }
    }
}
