//! Why an import stops, and the phase a running one is in. Both are typed with a neutral `Display`; the words a person
//! reads belong to the app.

use std::fmt;
use std::path::PathBuf;

/// Why an import stopped. The workspace is as it was before it.
#[derive(Debug)]
#[non_exhaustive]
pub enum ImportError {
    /// A file or folder couldn't be read, written or moved
    Io {
        /// The file or folder
        path: PathBuf,
        /// What the system said
        source: std::io::Error,
    },
    /// The source isn't a Notion export: a zip that doesn't read, or a folder without pages
    NotAnExport {
        /// What was found instead
        reason: String,
    },
    /// The import would write a file outside the workspace
    OutsideWorkspace {
        /// The path, relative to the workspace
        path: String,
    },
    /// A file the import moves in is in the workspace already, written there since the import started
    Taken {
        /// The path, relative to the workspace
        path: String,
    },
    /// Kioku's Markdown engine refused a page the import wrote, a fault of the import
    Unwritable {
        /// The page, relative to the workspace
        path: String,
        /// What the engine refused
        reason: String,
    },
    /// The answers an import recorded from Notion's API don't read
    #[cfg(feature = "notion-api")]
    Recording {
        /// The file that doesn't read
        path: PathBuf,
        /// What doesn't read in it
        reason: String,
    },
    /// Notion's API refused or failed
    #[cfg(feature = "notion-api")]
    Api(crate::notion::api::ApiError),
    /// The caller's commit of the moved files failed, with the caller's own message
    Commit(String),
}

impl ImportError {
    pub(crate) fn io(path: impl Into<PathBuf>) -> impl FnOnce(std::io::Error) -> ImportError {
        let path = path.into();
        move |source| ImportError::Io { path, source }
    }
}

impl fmt::Display for ImportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ImportError::Io { path, source } => write!(f, "{}: {source}", path.display()),
            ImportError::NotAnExport { reason } => write!(f, "not a Notion export: {reason}"),
            ImportError::OutsideWorkspace { path } => write!(f, "{path} is outside the workspace"),
            ImportError::Taken { path } => write!(f, "{path} is in the workspace already"),
            ImportError::Unwritable { path, reason } => {
                write!(f, "{path} can't be written: {reason}")
            }
            #[cfg(feature = "notion-api")]
            ImportError::Recording { path, reason } => {
                write!(f, "{} doesn't read: {reason}", path.display())
            }
            #[cfg(feature = "notion-api")]
            ImportError::Api(error) => write!(f, "{error}"),
            ImportError::Commit(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for ImportError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            ImportError::Io { source, .. } => Some(source),
            _ => None,
        }
    }
}

/// What a running import is doing, for the caller to word
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum Phase {
    /// Opening the export and listing its files
    ReadingExport,
    /// Reading pages, from the export or from Notion
    ReadingPages,
    /// Reading views and linked databases from Notion, once only those are left
    ReadingViews,
    /// Downloading files from Notion
    DownloadingFiles,
    /// Writing pages and databases into the staging folder
    WritingPages,
    /// Copying the export's attachments into the staging folder
    CopyingAttachments,
}
