//! The ops on `kioku.yaml`: `SetFavorite`, `SetSettings` and `SetPropertyType`

use super::write::write;
use super::{resolve, Author, Base, Merge, Step};
use crate::common::KiokuError;
use crate::modules::pages::settings::{self, TypeChange};
use kioku_format::database::PropertyType;
use kioku_format::frontmatter::Refusal;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::versions::Family;
use serde_json::{Map, Value};
use std::path::Path;

/// `kioku.yaml` with `path` at the end of its favorites, or without it, written from the file as it is under the
/// lock
pub(super) fn set_favorite(
    root: &Path,
    author: &Author,
    path: &str,
    is_favorite: bool,
    before: Option<&str>,
) -> Result<Step, KiokuError> {
    let file = resolve(root, SETTINGS_FILE)?;
    let current = if file.is_file() {
        let text = std::fs::read_to_string(&file)
            .map_err(|e| format!("Can't read {SETTINGS_FILE}: {e}"))?;
        Some(text)
    } else {
        None
    };
    // A new kioku.yaml starts with its format's tag, see "Versions" in crates/kioku-format/SPEC.md
    let text = current
        .clone()
        .unwrap_or_else(|| Family::Workspace.tag_line());
    let unreadable = |_| {
        return KiokuError::invalid(
            "Favorites can't be changed, since kioku.yaml doesn't read as settings. Fix its YAML first.",
        );
    };
    let mut list = settings::favorites(&text).map_err(unreadable)?;
    list.retain(|item| item.as_str() != Some(path));
    if is_favorite {
        let at = before
            .and_then(|before| list.iter().position(|item| item.as_str() == Some(before)))
            .unwrap_or(list.len());
        list.insert(at, Value::String(path.to_string()));
    }
    let next = settings::with_favorites(&text, &list).map_err(unreadable)?;
    let base = current.map_or(Base::New, Base::Text);
    return write(
        root,
        author,
        SETTINGS_FILE.to_string(),
        next,
        base,
        Merge::Never,
    );
}

pub(super) fn set_settings(
    root: &Path,
    author: &Author,
    set: Map<String, Value>,
) -> Result<Step, KiokuError> {
    return change_settings(root, author, "Settings", |text| {
        return settings::with_keys(text, &set);
    });
}

pub(super) fn set_property_type(
    root: &Path,
    author: &Author,
    name: &str,
    change: &TypeChange,
) -> Result<Step, KiokuError> {
    if let TypeChange::Type { to } = change {
        let kind = PropertyType::parse(to);
        if !kind.is_some_and(|kind| PropertyType::PLAIN.contains(&kind)) {
            return Err(KiokuError::invalid(format!(
                "A page outside a database can't have a {to} property"
            )));
        }
    }
    return change_settings(root, author, "The property type", |text| {
        return settings::with_property_type(text, name, change);
    });
}

/// `kioku.yaml` written with `change`, from the file as it is under the lock, a missing file starting with its
/// format's tag. `what` names what changes when the file doesn't read as settings.
pub(super) fn change_settings(
    root: &Path,
    author: &Author,
    what: &str,
    change: impl FnOnce(&str) -> Result<String, Refusal>,
) -> Result<Step, KiokuError> {
    let file = resolve(root, SETTINGS_FILE)?;
    let current = if file.is_file() {
        let text = std::fs::read_to_string(&file)
            .map_err(|e| format!("Can't read {SETTINGS_FILE}: {e}"))?;
        Some(text)
    } else {
        None
    };
    // See "Versions" in crates/kioku-format/SPEC.md
    let text = current
        .clone()
        .unwrap_or_else(|| Family::Workspace.tag_line());
    let next = change(&text).map_err(|_| {
        return KiokuError::invalid(format!(
            "{what} can't be changed, since kioku.yaml doesn't read as settings. Fix its YAML first."
        ));
    })?;
    let base = current.map_or(Base::New, Base::Text);
    return write(
        root,
        author,
        SETTINGS_FILE.to_string(),
        next,
        base,
        Merge::Never,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::pages::commands::set_property_type;
    use crate::modules::testing::{read, workspace};

    #[test]
    fn a_property_type_is_kept_in_kioku_yaml_and_its_undo_puts_the_entry_back() {
        let (dir, root) = workspace();
        let to = |kind: &str| TypeChange::Type { to: kind.into() };

        let before = set_property_type(root.clone(), "Due".into(), to("date")).unwrap();

        assert_eq!(before.0, None);
        assert!(read(&dir, "kioku.yaml").contains("properties:\n  Due: date\n"));
        let refused = set_property_type(root.clone(), "Due".into(), to("relation")).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        let undo = TypeChange::Entry { entry: before.0 };
        set_property_type(root.clone(), "Due".into(), undo).unwrap();
        assert!(!read(&dir, "kioku.yaml").contains("properties"));
    }
}
