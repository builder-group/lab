//! Checks that `src-tauri/src` depends downwards only, as docs/architecture/rust.md's layers say: each layer's code
//! names, as `crate::…`, only the layers it may use, and each module in `modules` only the modules before it. Tests
//! may use anything, so test files and every item or statement under `#[cfg(test)]` are left out, wherever in a
//! file it is.

use proc_macro2::TokenStream;
use quote::ToTokens;
use std::path::{Path, PathBuf};
use syn::parse::{ParseStream, Parser};
use syn::visit::Visit;
use syn::visit_mut::VisitMut;

/// Each layer and the layers below it that it may use
const LAYERS: [(&str, &[&str]); 5] = [
    ("cli", &["app", "modules", "environment", "common"]),
    ("app", &["modules", "environment", "common"]),
    ("modules", &["environment", "common"]),
    ("environment", &["common"]),
    ("common", &[]),
];

/// The modules in order: each uses only those before it
const MODULES: [&str; 16] = [
    "device_settings",
    "files",
    "index",
    "apps",
    "database",
    "changes",
    "trash",
    "pages",
    "templates",
    "history",
    "link_previews",
    "markdown",
    "sync",
    "agents",
    "workspace",
    "import",
];

/// The module a module's commands may use besides those before it: the write pipeline, which every command that
/// changes files builds its ops for
const COMMANDS_ALSO_USE: &str = "pages";

#[test]
fn each_layer_uses_only_the_layers_below_it() {
    let src = source();
    let mut problems = Vec::new();
    for (file, used) in production_files(&src) {
        let Some((layer, below)) = LAYERS
            .iter()
            .find(|(layer, _)| file.starts_with(src.join(layer)))
        else {
            continue;
        };
        for (other, _) in LAYERS {
            if other != *layer && !below.contains(&other) && used.layers.contains(&other) {
                let name = file.strip_prefix(&src).unwrap_or(&file).display();
                problems.push(format!("{name} uses {other}, which {layer} may not"));
            }
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn each_module_uses_only_the_modules_before_it() {
    let src = source();
    let modules = src.join("modules");
    let mut problems = Vec::new();
    for (file, used) in production_files(&src) {
        let Ok(path) = file.strip_prefix(&modules) else {
            continue;
        };
        let Some(module) = path.iter().next().and_then(|first| first.to_str()) else {
            continue;
        };
        let module = module.trim_end_matches(".rs");
        if module == "mod" {
            continue;
        }
        let Some(at) = MODULES.iter().position(|m| *m == module) else {
            problems.push(format!(
                "modules/{module} isn't in MODULES, which places every module"
            ));
            continue;
        };
        let is_commands = file.file_name().is_some_and(|name| name == "commands.rs");
        for other in &used.modules {
            let is_before = MODULES[..=at].contains(&other.as_str());
            if !is_before && !(is_commands && other == COMMANDS_ALSO_USE) {
                let name = path.display();
                problems.push(format!(
                    "modules/{name} uses {other}, which comes after {module}"
                ));
            }
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn code_under_cfg_test_is_left_out_wherever_it_is() {
    let text = "use crate::{common::a, app::b};\n#[cfg(test)]\nuse crate::cli::c;\nfn f() {\n    #[cfg(test)]\n    crate::cli::d()?;\n    crate::modules::e();\n    format!(\"{}\", crate::environment::f());\n}\n#[cfg(test)]\nmod tests {\n    use crate::cli::g;\n}\n";
    let used = used_outside_tests(syn::parse_file(text).unwrap());
    assert_eq!(used.layers, ["app", "common", "environment", "modules"]);
}

#[test]
fn modules_are_found_in_paths_use_trees_and_macros() {
    let text = "use crate::modules::{files, pages::{apply, order}};\nuse crate::{modules::index::sql, common};\nfn f() {\n    crate::modules::trash::list();\n    format!(\"{}\", crate::modules::history::git::run());\n}\n";
    let used = used_outside_tests(syn::parse_file(text).unwrap());
    assert_eq!(
        used.modules,
        ["files", "history", "index", "pages", "trash"]
    );
}

fn source() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
}

/// Each file under `src` outside tests with what its code outside tests uses
fn production_files(src: &Path) -> Vec<(PathBuf, Used)> {
    let files: Vec<(PathBuf, syn::File)> = rust_files(src)
        .into_iter()
        .map(|file| {
            let text = std::fs::read_to_string(&file).unwrap();
            let syntax = syn::parse_file(&text).unwrap();
            return (file, syntax);
        })
        .collect();
    // A file a `#[cfg(test)] mod name;` declares is a test file too, such as the modules' shared test helpers
    let test_files: Vec<PathBuf> = files
        .iter()
        .flat_map(|(file, syntax)| test_modules(file, syntax))
        .collect();
    return files
        .into_iter()
        .filter(|(file, _)| !test_files.contains(file))
        .map(|(file, syntax)| (file, used_outside_tests(syntax)))
        .collect();
}

/// What `syntax` uses, leaving out what is under `#[cfg(test)]`, each sorted once
fn used_outside_tests(mut syntax: syn::File) -> Used {
    WithoutTests.visit_file_mut(&mut syntax);
    let mut used = Used::default();
    used.visit_file(&syntax);
    used.layers.sort_unstable();
    used.layers.dedup();
    used.modules.sort_unstable();
    used.modules.dedup();
    return used;
}

/// Takes out every item, statement and impl item marked `#[cfg(test)]`
struct WithoutTests;

impl VisitMut for WithoutTests {
    fn visit_file_mut(&mut self, file: &mut syn::File) {
        file.items.retain(|item| !is_test_only(item));
        syn::visit_mut::visit_file_mut(self, file);
    }

    fn visit_item_mod_mut(&mut self, module: &mut syn::ItemMod) {
        if let Some((_, items)) = &mut module.content {
            items.retain(|item| !is_test_only(item));
        }
        syn::visit_mut::visit_item_mod_mut(self, module);
    }

    fn visit_item_impl_mut(&mut self, item: &mut syn::ItemImpl) {
        item.items.retain(|item| !is_test_only(item));
        syn::visit_mut::visit_item_impl_mut(self, item);
    }

    fn visit_block_mut(&mut self, block: &mut syn::Block) {
        block.stmts.retain(|stmt| !is_test_only(stmt));
        syn::visit_mut::visit_block_mut(self, block);
    }
}

/// Whether `node`'s outer attributes hold `#[cfg(test)]`
fn is_test_only(node: &impl ToTokens) -> bool {
    let attributes = |input: ParseStream| {
        let attributes = input.call(syn::Attribute::parse_outer)?;
        input.parse::<TokenStream>()?;
        return Ok(attributes);
    };
    let Ok(attributes) = attributes.parse2(node.to_token_stream()) else {
        return false;
    };
    return attributes.iter().any(|attribute| {
        return attribute.path().is_ident("cfg")
            && attribute
                .parse_args::<syn::Ident>()
                .is_ok_and(|ident| ident == "test");
    });
}

/// The layers a file names as `crate::<layer>`, and the modules as `crate::modules::<module>`, in paths, `use` trees
/// and macros' tokens
#[derive(Default)]
struct Used {
    layers: Vec<&'static str>,
    modules: Vec<String>,
}

impl Used {
    /// A path from `crate`: its first segment, and its second when there is one
    fn add(&mut self, first: &str, second: Option<&str>) {
        if let Some((layer, _)) = LAYERS.iter().find(|(layer, _)| *layer == first) {
            self.layers.push(layer);
        }
        if let (true, Some(module)) = (first == "modules", second) {
            self.modules.push(module.to_string());
        }
    }

    /// Each path from `crate` that `tree`, after `prefix`, names, up to its second segment
    fn add_tree(&mut self, tree: &syn::UseTree, prefix: &[String]) {
        let leaf = |name: &syn::Ident| [prefix, &[name.to_string()]].concat();
        let path = match tree {
            syn::UseTree::Path(inner) if prefix.len() < 2 => {
                return self.add_tree(&inner.tree, &leaf(&inner.ident));
            }
            syn::UseTree::Group(group) => {
                for item in &group.items {
                    self.add_tree(item, prefix);
                }
                return;
            }
            syn::UseTree::Path(inner) => leaf(&inner.ident),
            syn::UseTree::Name(name) => leaf(&name.ident),
            syn::UseTree::Rename(rename) => leaf(&rename.ident),
            syn::UseTree::Glob(_) => prefix.to_vec(),
        };
        if let Some(first) = path.first() {
            self.add(first, path.get(1).map(String::as_str));
        }
    }
}

impl<'ast> Visit<'ast> for Used {
    fn visit_path(&mut self, path: &'ast syn::Path) {
        let segments: Vec<String> = path
            .segments
            .iter()
            .map(|segment| segment.ident.to_string())
            .collect();
        if let [first, rest @ ..] = segments.as_slice() {
            if first == "crate" && !rest.is_empty() {
                self.add(&rest[0], rest.get(1).map(String::as_str));
            }
        }
        syn::visit::visit_path(self, path);
    }

    fn visit_use_path(&mut self, path: &'ast syn::UsePath) {
        if path.ident == "crate" {
            self.add_tree(&path.tree, &[]);
        }
        syn::visit::visit_use_path(self, path);
    }

    fn visit_macro(&mut self, mac: &'ast syn::Macro) {
        let tokens = flatten(mac.tokens.clone());
        for (at, window) in tokens.windows(4).enumerate() {
            if window[0] == "crate" && window[1] == ":" && window[2] == ":" {
                let second = match tokens.get(at + 4..at + 7) {
                    Some([colon, other, name]) if colon == ":" && other == ":" => {
                        Some(name.as_str())
                    }
                    _ => None,
                };
                self.add(&window[3], second);
            }
        }
        syn::visit::visit_macro(self, mac);
    }
}

/// A token stream's identifiers and punctuation in order, groups opened
fn flatten(tokens: TokenStream) -> Vec<String> {
    let mut out = Vec::new();
    for token in tokens {
        match token {
            proc_macro2::TokenTree::Group(group) => out.extend(flatten(group.stream())),
            other => out.push(other.to_string()),
        }
    }
    return out;
}

/// The files of the modules `syntax`, the file at `file`, declares as `#[cfg(test)] mod name;`
fn test_modules(file: &Path, syntax: &syn::File) -> Vec<PathBuf> {
    let is_root = file
        .file_name()
        .is_some_and(|name| name == "mod.rs" || name == "lib.rs" || name == "main.rs");
    let dir = if is_root {
        file.parent().unwrap().to_path_buf()
    } else {
        file.with_extension("")
    };
    return syntax
        .items
        .iter()
        .filter_map(|item| match item {
            syn::Item::Mod(module) if module.content.is_none() && is_test_only(item) => {
                let name = module.ident.to_string();
                return Some([
                    dir.join(format!("{name}.rs")),
                    dir.join(name).join("mod.rs"),
                ]);
            }
            _ => None,
        })
        .flatten()
        .collect();
}

/// The `.rs` files under `folder`, without test files
fn rust_files(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(folder).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name != "tests") {
                files.extend(rust_files(&path));
            }
        } else if path.extension().is_some_and(|extension| extension == "rs")
            && path.file_name().is_some_and(|name| name != "tests.rs")
        {
            files.push(path);
        }
    }
    return files;
}
