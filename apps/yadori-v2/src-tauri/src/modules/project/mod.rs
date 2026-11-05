//! Loading and saving `.yadori` files

pub mod commands;

use std::path::Path;
use yadori_core::{parse_project, ValidationIssue};

#[derive(Debug, Clone, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ProjectFileError {
    Io { message: String },
    Invalid { messages: Vec<String> },
}

impl ProjectFileError {
    fn invalid(issues: Vec<ValidationIssue>) -> Self {
        return Self::Invalid {
            messages: issues.iter().map(ToString::to_string).collect(),
        };
    }
}

pub fn read_project(path: &Path) -> Result<String, ProjectFileError> {
    return std::fs::read_to_string(path).map_err(|error| ProjectFileError::Io { message: error.to_string() });
}

/// Writes only a valid project, in a stable order. Goes through a temporary file, so a failed save leaves the old file.
pub fn write_project(path: &Path, text: &str) -> Result<(), ProjectFileError> {
    let project = parse_project(text).map_err(ProjectFileError::invalid)?;
    let saved = serde_json::to_string_pretty(&project).map_err(|error| ProjectFileError::Io { message: error.to_string() })?;
    let temporary = path.with_extension("yadori.tmp");
    std::fs::write(&temporary, saved + "\n").map_err(|error| ProjectFileError::Io { message: error.to_string() })?;
    return std::fs::rename(&temporary, path).map_err(|error| ProjectFileError::Io { message: error.to_string() });
}

#[cfg(test)]
mod tests {
    use super::*;
    use yadori_core::project::Project;

    fn temporary_path(name: &str) -> std::path::PathBuf {
        return std::env::temp_dir().join(format!("yadori-test-{}-{name}.yadori", std::process::id()));
    }

    #[test]
    fn saved_project_reads_back_the_same() {
        let path = temporary_path("round-trip");
        let project = Project::empty();
        write_project(&path, &serde_json::to_string(&project).unwrap()).unwrap();
        let text = read_project(&path).unwrap();
        assert_eq!(parse_project(&text).unwrap(), project);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn an_invalid_project_is_not_written_and_keeps_the_old_file() {
        let path = temporary_path("keeps-old");
        std::fs::write(&path, "old").unwrap();
        assert!(matches!(write_project(&path, "{}"), Err(ProjectFileError::Invalid { .. })));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "old");
        std::fs::remove_file(path).unwrap();
    }
}
