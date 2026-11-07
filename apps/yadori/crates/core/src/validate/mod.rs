//! Strict validation. Every problem has a named code and a path, and all problems are reported at once, so an agent can
//! fix a file in one pass.

mod art;
mod pack;
mod part;
mod project;

pub use art::unsafe_content as drawing_problem;
pub use pack::{build_pack, build_user_pack, settle_pack_loads, validate_catalog, PackLoad, PackLoadOrigin};
pub use project::{parse_project, validate_project};

/// Checks one definition as it would sit in a project, for a command adding it to the parts list
pub fn validate_project_part(definition: &crate::part::PartDefinition) -> Result<(), Vec<ValidationIssue>> {
    let mut issues = Issues::default();
    part::validate_part(definition, part::PartHome::Project, "definition", &mut issues);
    return issues.into_result();
}

use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum ValidationCode {
    MissingFile,
    MalformedJson,
    UnsupportedFormat,
    SchemaMismatch,
    MissingText,
    NegativeValue,
    NotAWholeNumber,
    InvalidCurrency,
    InvalidDate,
    NoCanvas,
    DuplicateCanvas,
    UnknownCanvas,
    UnknownPart,
    UnknownFrame,
    UnknownGroup,
    UnknownPlacement,
    UnknownPort,
    FrameOnOtherCanvas,
    InvalidRotation,
    EmptySize,
    NotAMaterial,
    ConfirmedLengthUnknown,
    ConnectionAcrossCanvases,
    PortJoinedToItself,
    DuplicatePort,
    PortOutsideBody,
    UnknownFactSource,
    FactUnitMismatch,
    InvalidRollLength,
    InvalidPackId,
    InvalidPackVersion,
    DuplicateDomain,
    DuplicatePortKind,
    UnknownDomain,
    UnknownPortKind,
    DuplicatePart,
    ArtMissing,
    ArtPathInvalid,
    InvalidImage,
    ArtViewBoxMismatch,
    ArtUnsafe,
    DuplicateTable,
    TableRowWidth,
    DuplicateRule,
    UnknownRuleType,
    RuleSeverityNotAllowed,
    RuleParams,
    UnknownTable,
    CatalogConflict,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ValidationIssue {
    pub code: ValidationCode,
    /// Where the problem is, such as `runs.r1.materialId` or `parts/fuse.json: ports.0.kind`
    pub path: String,
    pub message: String,
}

impl std::fmt::Display for ValidationIssue {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        return write!(formatter, "{}: {} ({})", self.path, self.message, serde_json::to_value(self.code).ok().and_then(|code| code.as_str().map(str::to_string)).unwrap_or_default());
    }
}

/// Collects problems while walking a document
#[derive(Debug, Default)]
pub(crate) struct Issues(pub(crate) Vec<ValidationIssue>);

impl Issues {
    pub(crate) fn add(&mut self, code: ValidationCode, path: impl Into<String>, message: impl Into<String>) {
        self.0.push(ValidationIssue {
            code,
            path: path.into(),
            message: message.into(),
        });
    }

    pub(crate) fn text(&mut self, value: &str, path: impl Into<String>) {
        if value.trim().is_empty() {
            self.add(ValidationCode::MissingText, path, "must not be empty");
        }
    }

    pub(crate) fn non_negative(&mut self, value: f64, path: impl Into<String>) {
        if !(value >= 0.0) {
            self.add(ValidationCode::NegativeValue, path, format!("must be zero or more, got {value}"));
        }
    }

    pub(crate) fn currency(&mut self, code: &str, path: impl Into<String>) {
        let is_valid = code.len() == 3 && code.chars().all(|letter| letter.is_ascii_uppercase());
        if !is_valid {
            self.add(ValidationCode::InvalidCurrency, path, format!("`{code}` is not a three-letter currency code"));
        }
    }

    pub(crate) fn date(&mut self, date: Option<&str>, path: impl Into<String>) {
        let Some(date) = date else {
            return;
        };
        let bytes = date.as_bytes();
        let is_valid = bytes.len() == 10
            && bytes[4] == b'-'
            && bytes[7] == b'-'
            && bytes.iter().enumerate().all(|(index, byte)| index == 4 || index == 7 || byte.is_ascii_digit());
        if !is_valid {
            self.add(ValidationCode::InvalidDate, path, format!("`{date}` is not a YYYY-MM-DD date"));
        }
    }

    pub(crate) fn into_result(self) -> Result<(), Vec<ValidationIssue>> {
        if self.0.is_empty() {
            return Ok(());
        }
        return Err(self.0);
    }
}

/// Parses text into a type with named errors and the path of the problem
pub(crate) fn parse_strict<T: serde::de::DeserializeOwned>(text: &str, path_prefix: &str) -> Result<T, ValidationIssue> {
    let mut deserializer = serde_json::Deserializer::from_str(text);
    let parsed: Result<T, _> = serde_path_to_error::deserialize(&mut deserializer);
    return match parsed {
        Ok(value) => match deserializer.end() {
            Ok(()) => Ok(value),
            Err(error) => Err(ValidationIssue {
                code: ValidationCode::MalformedJson,
                path: path_prefix.to_string(),
                message: error.to_string(),
            }),
        },
        Err(error) => {
            let inner = error.inner();
            let code = if inner.is_syntax() || inner.is_eof() {
                ValidationCode::MalformedJson
            } else {
                ValidationCode::SchemaMismatch
            };
            let location = error.path().to_string();
            let path = match (path_prefix.is_empty(), location.as_str()) {
                (_, ".") => path_prefix.to_string(),
                (true, _) => location,
                (false, _) => format!("{path_prefix}: {location}"),
            };
            Err(ValidationIssue {
                code,
                path,
                message: inner.to_string(),
            })
        }
    };
}
