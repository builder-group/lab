//! `KiokuError`, the error every command answers with: a kind the window and tests branch on, and a message for the
//! person or the agent. The window turns it into a thrown `CommandError`, see `src/environment/host/errors.ts`, and
//! `kioku mcp` answers an agent with its message.
//!
//! Module code below the commands mostly returns `Result<_, String>`. Such a message becomes `Io` at the command, so
//! an error that the window or an agent can act on, such as a write refused for a change since it was read, gets its
//! own kind where it is found. The other way there is no conversion: code returning `String` that calls code
//! returning `KiokuError` drops the kind in plain sight, with `.map_err(|e| e.message)`.

use serde::Serialize;
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct KiokuError {
    pub kind: ErrorKind,
    /// What happened, written for the person, or for the agent when an agent made the call
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    /// The file changed since the caller read it, and the edit overlaps that change
    ChangedSinceRead,
    /// A file is where the call means to make one, made since the caller looked
    CreatedMeanwhile,
    /// The file the caller read and edited was deleted since
    DeletedSinceRead,
    /// No file or page at the path
    NotFound,
    /// The call itself doesn't fit, such as a path outside the workspace or a value of the wrong type
    Invalid,
    /// Reading or writing files, or the index, failed
    Io,
    /// A git command failed
    Git,
}

impl KiokuError {
    pub fn new(kind: ErrorKind, message: impl Into<String>) -> KiokuError {
        return KiokuError {
            kind,
            message: message.into(),
        };
    }

    pub fn invalid(message: impl Into<String>) -> KiokuError {
        return KiokuError::new(ErrorKind::Invalid, message);
    }

    pub fn not_found(message: impl Into<String>) -> KiokuError {
        return KiokuError::new(ErrorKind::NotFound, message);
    }

    pub fn git(message: impl Into<String>) -> KiokuError {
        return KiokuError::new(ErrorKind::Git, message);
    }

    /// What a call answers when Kioku panicked on it, a bug, so the caller hears back instead of waiting for good
    pub fn bug() -> KiokuError {
        return KiokuError::invalid(
            "Kioku ran into a bug and stopped this action. Try again, and if it happens again, report it with the \
             log from Help › Reveal Logs.",
        );
    }
}

impl fmt::Display for KiokuError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        return f.write_str(&self.message);
    }
}

impl std::error::Error for KiokuError {}

/// A message from module code without a kind of its own
impl From<String> for KiokuError {
    fn from(message: String) -> KiokuError {
        return KiokuError::new(ErrorKind::Io, message);
    }
}

impl From<&str> for KiokuError {
    fn from(message: &str) -> KiokuError {
        return KiokuError::from(message.to_string());
    }
}
