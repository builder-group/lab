//! Project and pack types, validation and analysis. Pure Rust with no I/O and no host, so the desktop host, the CLI
//! and the WebAssembly module all run the same code.

pub mod analysis;
pub mod bindings;
pub mod fact;
pub mod ids;
pub mod pack;
pub mod part;
pub mod project;
pub mod units;
pub mod validate;

pub use analysis::{analyze, suggest, Analysis, Severity};
pub use pack::{Catalog, Pack, PackFile, PackFiles};
pub use project::Project;
pub use validate::{build_pack, build_user_pack, parse_project, settle_pack_loads, validate_catalog, validate_project, validate_project_part, PackLoad, PackLoadOrigin, ValidationCode, ValidationIssue};
