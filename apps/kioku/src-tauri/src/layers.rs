//! Checks that `src-tauri/src` depends downwards only, as docs/architecture/rust.md's layers say: each layer's code
//! names, as `crate::…`, only the layers it may use. Tests may use any layer, so test files and every item or
//! statement under `#[cfg(test)]` are left out, wherever in a file it is.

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

#[test]
fn each_layer_uses_only_the_layers_below_it() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let files: Vec<(PathBuf, syn::File)> = rust_files(&src)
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
    let mut problems = Vec::new();
    for (layer, below) in LAYERS {
        let in_layer = files.iter().filter(|(file, _)| {
            return file.starts_with(src.join(layer)) && !test_files.contains(file);
        });
        for (file, syntax) in in_layer {
            let mut syntax = syntax.clone();
            WithoutTests.visit_file_mut(&mut syntax);
            let mut used = Used::default();
            used.visit_file(&syntax);
            for (other, _) in LAYERS {
                if other != layer && !below.contains(&other) && used.layers.contains(&other) {
                    let name = file.strip_prefix(&src).unwrap_or(file).display();
                    problems.push(format!("{name} uses {other}, which {layer} may not"));
                }
            }
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn code_under_cfg_test_is_left_out_wherever_it_is() {
    let text = "use crate::{common::a, app::b};\n#[cfg(test)]\nuse crate::cli::c;\nfn f() {\n    #[cfg(test)]\n    crate::cli::d()?;\n    crate::modules::e();\n    format!(\"{}\", crate::environment::f());\n}\n#[cfg(test)]\nmod tests {\n    use crate::cli::g;\n}\n";
    let mut syntax = syn::parse_file(text).unwrap();
    WithoutTests.visit_file_mut(&mut syntax);
    let mut used = Used::default();
    used.visit_file(&syntax);
    used.layers.sort_unstable();
    used.layers.dedup();
    assert_eq!(used.layers, ["app", "common", "environment", "modules"]);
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

/// The layers a file names as `crate::<layer>`, in paths, `use` trees and macros' tokens
#[derive(Default)]
struct Used {
    layers: Vec<&'static str>,
}

impl Used {
    fn add(&mut self, name: &str) {
        if let Some((layer, _)) = LAYERS.iter().find(|(layer, _)| *layer == name) {
            self.layers.push(layer);
        }
    }
}

impl<'ast> Visit<'ast> for Used {
    fn visit_path(&mut self, path: &'ast syn::Path) {
        let mut segments = path.segments.iter();
        if segments.next().is_some_and(|first| first.ident == "crate") {
            if let Some(second) = segments.next() {
                self.add(&second.ident.to_string());
            }
        }
        syn::visit::visit_path(self, path);
    }

    fn visit_use_path(&mut self, path: &'ast syn::UsePath) {
        if path.ident == "crate" {
            let mut next = vec![&*path.tree];
            while let Some(tree) = next.pop() {
                match tree {
                    syn::UseTree::Path(inner) => self.add(&inner.ident.to_string()),
                    syn::UseTree::Name(name) => self.add(&name.ident.to_string()),
                    syn::UseTree::Rename(rename) => self.add(&rename.ident.to_string()),
                    syn::UseTree::Group(group) => next.extend(group.items.iter()),
                    syn::UseTree::Glob(_) => {}
                }
            }
        }
        syn::visit::visit_use_path(self, path);
    }

    fn visit_macro(&mut self, mac: &'ast syn::Macro) {
        let tokens = flatten(mac.tokens.clone());
        for window in tokens.windows(4) {
            if window[0] == "crate" && window[1] == ":" && window[2] == ":" {
                self.add(&window[3]);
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
