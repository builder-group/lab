//! The Catalog from the outside: finding parts, and adding one to the person's own pack. No window needed, so the CLI and
//! `yadori mcp` use this directly, and the open app reloads its packs afterwards.

pub mod drawing;
pub mod import;
pub mod part_review;
pub mod search;
pub mod shape;
pub mod user_pack;

use serde::Serialize;
use yadori_core::ValidationIssue;

/// One problem with something submitted, precise enough for an agent to fix it without asking
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PartIssue {
    pub code: String,
    /// Where the problem is, such as `part.ports.0.kind` or `art/fuse.svg`
    pub path: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
}

impl PartIssue {
    pub fn new(code: &str, path: impl Into<String>, message: impl Into<String>) -> Self {
        return Self {
            code: code.to_string(),
            path: path.into(),
            message: message.into(),
            fix: None,
        };
    }

    pub fn fix(mut self, fix: impl Into<String>) -> Self {
        self.fix = Some(fix.into());
        return self;
    }

    pub fn from_core(issue: &ValidationIssue) -> Self {
        let code = serde_json::to_value(issue.code).ok().and_then(|code| code.as_str().map(str::to_string)).unwrap_or_default();
        return Self {
            code,
            path: issue.path.clone(),
            message: issue.message.clone(),
            fix: None,
        };
    }
}

impl std::fmt::Display for PartIssue {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {} ({})", self.path, self.message, self.code)?;
        if let Some(fix) = &self.fix {
            write!(formatter, "\n    Fix: {fix}")?;
        }
        return Ok(());
    }
}
