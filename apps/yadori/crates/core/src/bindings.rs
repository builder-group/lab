//! The types TypeScript sees. `src/environment/core/core.gen.ts` is generated from this list.

use crate::analysis::Analysis;
use crate::pack::{Pack, PackFiles};
use crate::part::PartLook;
use crate::project::Project;
use crate::validate::{PackLoad, ValidationIssue};
use specta::Types;

pub fn types() -> Types {
    return Types::default()
        .register::<Project>()
        .register::<Pack>()
        .register::<PackFiles>()
        .register::<PackLoad>()
        .register::<Analysis>()
        .register::<PartLook>()
        .register::<ValidationIssue>();
}

#[cfg(test)]
mod tests {
    /// Writes the TypeScript types to `YADORI_CORE_BINDINGS_OUT` or the temp folder, so a changed type can be checked
    /// without starting anything. `pnpm bindings:check` compares the result with the committed file.
    #[test]
    fn exports_typescript_bindings() {
        let out = std::env::var("YADORI_CORE_BINDINGS_OUT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|_| std::env::temp_dir().join("yadori-core.gen.ts"));
        specta_typescript::Typescript::default()
            .export_to(&out, &super::types(), specta_serde::Format)
            .unwrap();
        let bindings = std::fs::read_to_string(out).unwrap();
        assert!(bindings.contains("export type Project"));
        assert!(bindings.contains("export type Analysis"));
    }
}
