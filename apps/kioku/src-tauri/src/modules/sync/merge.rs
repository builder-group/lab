//! Merging this device's versions with another device's, without touching the files: `git merge-tree` works the merge
//! out in git's object store, Kioku merges what git couldn't in YAML (`kioku_format::yaml_merge`), and what is left is
//! a conflict for the person to choose on. Their choices make the merge's tree, and the merge commit has both devices'
//! versions as parents, so the history holds both sides. Only then do the files change, see `remote::pull`.
//!
//! Paths here start at the checkout's top, as git's trees have them.

use crate::common::KiokuError;
use crate::environment::git::{self, run, run_ok, run_with_env};
use crate::environment::workspace;
use crate::modules::history::git::{executables, identity_args};
use crate::modules::sync::repair;
use kioku_format::frontmatter;
use kioku_format::names;
use kioku_format::title;
use kioku_format::yaml_merge;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use yaml_rust2::{Yaml, YamlLoader};

/// A merge worked out: its tree, with Kioku's own merges in, and the files left for the person
pub struct Merged {
    pub tree: String,
    pub conflicts: Vec<Conflict>,
}

/// A file both devices changed in ways that don't merge, by its blob on each side, `None` where it doesn't exist
#[derive(Debug, Clone, PartialEq)]
pub struct Conflict {
    pub path: String,
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
}

/// How the person resolved a conflict
#[derive(Debug, Clone)]
pub enum Keep {
    /// This device's file, or none when this device deleted it
    Ours,
    /// The other device's file, or none when it deleted it
    Theirs,
    /// This device's file at its path and the other device's as a copy beside it
    Both,
    /// The text the person wrote from both
    Text(String),
}

/// Files over this size aren't merged as text, as git doesn't either
const LARGEST_TEXT: usize = 8 * 1024 * 1024;

/// The merge of `ours` and `theirs`, commits both
pub fn merge(root: &Path, ours: &str, theirs: &str) -> Result<Merged, String> {
    let top = top_of(root)?;
    let output = run(&top, &["merge-tree", "--write-tree", "-z", ours, theirs])?;
    let mut records = output.stdout.split('\0');
    let tree = records.next().unwrap_or_default().trim().to_string();
    if tree.len() < 40 || !tree.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(output.stderr);
    }
    // Conflicted entries, `<mode> <blob> <stage>\t<path>`, up to an empty record
    let mut stages: BTreeMap<String, Conflict> = BTreeMap::new();
    for record in records.by_ref() {
        if record.is_empty() {
            break;
        }
        let Some((meta, path)) = record.split_once('\t') else {
            continue;
        };
        let fields: Vec<&str> = meta.split(' ').collect();
        let [_, blob, stage] = fields.as_slice() else {
            continue;
        };
        let conflict = stages.entry(path.to_string()).or_insert_with(|| Conflict {
            path: path.to_string(),
            base: None,
            ours: None,
            theirs: None,
        });
        let side = match *stage {
            "1" => &mut conflict.base,
            "2" => &mut conflict.ours,
            _ => &mut conflict.theirs,
        };
        *side = Some(blob.to_string());
    }
    let base = merge_base(&top, ours, theirs);
    if let Some(base) = &base {
        for conflict in unreadable_merges(&top, base, ours, theirs, &tree, &stages)? {
            stages.insert(conflict.path.clone(), conflict);
        }
    }
    // A file one side moved is one file in the merge, also where git's likeness didn't pair it
    let mut replaced = repair::fold(root, &top, ours, theirs, &mut stages)?;
    let mut conflicts = Vec::new();
    for conflict in stages.into_values() {
        match merge_structured(&top, &conflict)? {
            Some(text) => {
                let blob = store_text(&top, &conflict.path, &text)?;
                replaced.push((conflict.path, Some(blob)));
            }
            None => conflicts.push(conflict),
        }
    }
    let tree = if replaced.is_empty() {
        tree
    } else {
        tree_with_entries(root, &tree, &replaced)?
    };
    return Ok(Merged { tree, conflicts });
}

/// The tree of the merge with each conflict resolved as `choices` say, and the paths of the other device's copies
/// Keep both made, from the top. `Err` when a conflict has no choice, such as when the files changed since the
/// person looked.
pub fn resolve(
    root: &Path,
    ours: &str,
    theirs: &str,
    choices: &[(String, Keep)],
) -> Result<(String, Vec<String>), KiokuError> {
    let top = top_of(root).map_err(KiokuError::git)?;
    let merged = merge(root, ours, theirs).map_err(KiokuError::git)?;
    let mut replaced: Vec<(String, Option<String>)> = Vec::new();
    let mut copies = Vec::new();
    for conflict in &merged.conflicts {
        let Some((_, keep)) = choices.iter().find(|(path, _)| *path == conflict.path) else {
            return Err(KiokuError::invalid(format!(
                "{} changed again since you chose. Look at the pages again.",
                conflict.path
            )));
        };
        match keep {
            Keep::Ours => replaced.push((conflict.path.clone(), conflict.ours.clone())),
            Keep::Theirs => replaced.push((conflict.path.clone(), conflict.theirs.clone())),
            Keep::Both => {
                let (Some(ours_blob), Some(theirs_blob)) = (&conflict.ours, &conflict.theirs)
                else {
                    // One side deleted it: both is the one there is
                    let kept = conflict.ours.clone().or_else(|| conflict.theirs.clone());
                    replaced.push((conflict.path.clone(), kept));
                    continue;
                };
                replaced.push((conflict.path.clone(), Some(ours_blob.clone())));
                let copy = copy_path(&top, &merged.tree, &conflict.path, &replaced)
                    .map_err(KiokuError::git)?;
                let blob = titled_copy(&top, &conflict.path, &copy, theirs_blob)
                    .map_err(KiokuError::git)?;
                copies.push(copy.clone());
                replaced.push((copy, Some(blob)));
            }
            Keep::Text(text) => {
                let blob = store_text(&top, &conflict.path, text).map_err(KiokuError::git)?;
                replaced.push((conflict.path.clone(), Some(blob)));
            }
        }
    }
    let tree = tree_with_entries(root, &merged.tree, &replaced).map_err(KiokuError::git)?;
    let tree = repaired(root, ours, theirs, &tree).map_err(KiokuError::git)?;
    return Ok((tree, copies));
}

/// `tree`, a merge of `ours` and `theirs`, with the references each side wrote to what the other moved pointed at
/// where it went, see `repair`
pub fn repaired(root: &Path, ours: &str, theirs: &str, tree: &str) -> Result<String, String> {
    let top = top_of(root)?;
    let replaced = repair::repairs(root, &top, ours, theirs, tree)?;
    if replaced.is_empty() {
        return Ok(tree.to_string());
    }
    return tree_with_entries(root, tree, &replaced);
}

/// A merge commit of `tree` after `ours` and `theirs`, named `message`
pub fn commit_merge(
    root: &Path,
    tree: &str,
    ours: &str,
    theirs: &str,
    message: &str,
) -> Result<String, String> {
    let mut args = identity_args(root);
    args.extend(["commit-tree", tree, "-p", ours, "-p", theirs, "-m", message]);
    return Ok(run_ok(root, &args)?.trim().to_string());
}

/// The text the person starts from when they choose to edit: what merges merged, with both devices' text where
/// they differ, this device's first
pub fn draft(root: &Path, conflict: &Conflict) -> Result<String, String> {
    let top = top_of(root)?;
    let [base, ours, theirs] = texts(&top, conflict)?;
    let (base, ours, theirs) = (
        base.unwrap_or_default(),
        ours.unwrap_or_default(),
        theirs.unwrap_or_default(),
    );
    if names::is_page(&conflict.path) {
        let (b_yaml, b_body) = page_parts(&base);
        let (o_yaml, o_body) = page_parts(&ours);
        let (t_yaml, t_body) = page_parts(&theirs);
        let body = merge_file(&top, &conflict.path, b_body, o_body, t_body, true)?.0;
        let yaml = yaml_merge::merge_mapping(b_yaml, o_yaml, t_yaml).ok();
        return Ok(match yaml {
            Some(yaml) => join_page(&ours, &theirs, &yaml, &body),
            None => merge_file(&top, &conflict.path, &base, &ours, &theirs, true)?.0,
        });
    }
    return Ok(merge_file(&top, &conflict.path, &base, &ours, &theirs, true)?.0);
}

// MARK: - Kioku's own merges

/// A conflict Kioku can merge itself, in its frontmatter or YAML by entries and a page's body as git does, `None`
/// when it is the person's to choose
fn merge_structured(top: &Path, conflict: &Conflict) -> Result<Option<String>, String> {
    let (Some(_), Some(_)) = (&conflict.ours, &conflict.theirs) else {
        return Ok(None);
    };
    let is_page = names::is_page(&conflict.path);
    let is_yaml = names::is_yaml(&conflict.path);
    if !is_page && !is_yaml {
        return Ok(None);
    }
    let [base, ours, theirs] = texts(top, conflict)?;
    let (Some(ours), Some(theirs)) = (ours, theirs) else {
        return Ok(None);
    };
    let base = base.unwrap_or_default();
    if is_yaml {
        let merged = yaml_merge::merge_mapping(&base, &ours, &theirs).ok();
        return Ok(merged.filter(|text| reads_as_mapping(text)));
    }
    let (b_yaml, b_body) = page_parts(&base);
    let (o_yaml, o_body) = page_parts(&ours);
    let (t_yaml, t_body) = page_parts(&theirs);
    let Ok(yaml) = yaml_merge::merge_mapping(b_yaml, o_yaml, t_yaml) else {
        return Ok(None);
    };
    let (body, is_clean) = merge_file(top, &conflict.path, b_body, o_body, t_body, false)?;
    if !is_clean {
        return Ok(None);
    }
    let text = join_page(&ours, &theirs, &yaml, &body);
    return Ok((frontmatter::read(&text).is_ok()).then_some(text));
}

/// A page's frontmatter YAML and its body, the YAML empty without one
fn page_parts(text: &str) -> (&str, &str) {
    return match frontmatter::split(text) {
        Some(split) => (split.yaml, split.body),
        None => ("", text),
    };
}

/// A page from merged YAML and body, with the `---` lines of whichever side had a frontmatter
fn join_page(ours: &str, theirs: &str, yaml: &str, body: &str) -> String {
    if yaml.trim().is_empty() {
        return body.to_string();
    }
    let split = frontmatter::split(ours).or_else(|| frontmatter::split(theirs));
    let (open, close) = split.map_or(("---\n", "---\n"), |s| (s.open, s.close));
    let close = if close.ends_with('\n') {
        close.to_string()
    } else {
        format!("{close}\n")
    };
    return format!("{open}{yaml}{close}{body}");
}

/// Git's line merge of three texts, and whether it was clean. With `union`, both sides' lines are kept where they
/// conflict, this device's first, with no markers.
fn merge_file(
    top: &Path,
    path: &str,
    base: &str,
    ours: &str,
    theirs: &str,
    union: bool,
) -> Result<(String, bool), String> {
    let base = store_text(top, path, base)?;
    let ours = store_text(top, path, ours)?;
    let theirs = store_text(top, path, theirs)?;
    let flags: &[&str] = if union { &["--union"] } else { &[] };
    // `git merge-file` takes this side first, then the base
    let output = git::merge_blobs(top, [&ours, &base, &theirs], flags)?;
    // The exit code counts conflicts; a negative one is an error, which leaves nothing on stdout
    if !output.ok && output.stdout.is_empty() && !output.stderr.is_empty() {
        return Err(output.stderr);
    }
    return Ok((
        String::from_utf8_lossy(&output.stdout).to_string(),
        output.ok,
    ));
}

/// Files both devices changed that git merged line by line into YAML that no longer reads, such as a frontmatter
/// with a key twice, or into an `order:` that names one thing twice, as when both devices dragged the same row to
/// different places. Each is a conflict for Kioku's own merge first, since a clean line merge isn't proof the result
/// still holds.
fn unreadable_merges(
    top: &Path,
    base: &str,
    ours: &str,
    theirs: &str,
    tree: &str,
    conflicted: &BTreeMap<String, Conflict>,
) -> Result<Vec<Conflict>, String> {
    let changed = |side: &str| -> Result<Vec<String>, String> {
        let out = run_ok(
            top,
            &["diff", "--name-only", "-z", "--no-renames", base, side],
        )?;
        return Ok(out
            .split('\0')
            .filter(|p| !p.is_empty())
            .map(String::from)
            .collect());
    };
    let theirs_changed = changed(theirs)?;
    let mut found = Vec::new();
    for path in changed(ours)? {
        let is_yaml_kind = names::is_page(&path) || names::is_yaml(&path);
        if !is_yaml_kind || conflicted.contains_key(&path) || !theirs_changed.contains(&path) {
            continue;
        }
        let Some(merged) = git::read_blob(top, &format!("{tree}:{path}"))? else {
            continue;
        };
        let reads = if names::is_page(&path) {
            frontmatter::read(&merged).is_ok()
        } else {
            reads_as_mapping(&merged)
        };
        if reads && !repeats_a_name(&path, &merged) {
            continue;
        }
        let blob = |rev: &str| git::rev(top, &format!("{rev}:{path}"));
        found.push(Conflict {
            path: path.clone(),
            base: blob(base)?,
            ours: blob(ours)?,
            theirs: blob(theirs)?,
        });
    }
    return Ok(found);
}

/// Whether an `order:` of `text`, the file at `path`, a page's frontmatter or a YAML file, in a view or anywhere,
/// names a thing twice
fn repeats_a_name(path: &str, text: &str) -> bool {
    let yaml = if names::is_page(path) {
        let Some(split) = frontmatter::split(text) else {
            return false;
        };
        split.yaml
    } else {
        text
    };
    let Ok(docs) = YamlLoader::load_from_str(yaml) else {
        return false;
    };
    fn repeats(value: &Yaml) -> bool {
        return match value {
            Yaml::Hash(map) => map.iter().any(|(key, value)| {
                let is_order = key.as_str() == Some(kioku_format::order::KEY);
                if let (true, Yaml::Array(items)) = (is_order, value) {
                    let mut seen = HashSet::new();
                    let is_repeated = items
                        .iter()
                        .filter_map(Yaml::as_str)
                        .any(|name| !seen.insert(names::fold(name)));
                    if is_repeated {
                        return true;
                    }
                }
                repeats(value)
            }),
            Yaml::Array(items) => items.iter().any(repeats),
            _ => false,
        };
    }
    return docs.iter().any(repeats);
}

fn reads_as_mapping(text: &str) -> bool {
    return match YamlLoader::load_from_str(text) {
        Ok(docs) => docs.is_empty() || matches!(docs[0], Yaml::Hash(_) | Yaml::Null),
        Err(_) => false,
    };
}

/// The three sides' texts, `None` for a side without the file. A file that isn't UTF-8 or is too large isn't text.
fn texts(top: &Path, conflict: &Conflict) -> Result<[Option<String>; 3], String> {
    let read = |blob: &Option<String>| -> Result<Option<String>, String> {
        let Some(blob) = blob else {
            return Ok(None);
        };
        let bytes = git::read_blob_bytes(top, blob)?.unwrap_or_default();
        if bytes.len() > LARGEST_TEXT {
            return Err("too large".to_string());
        }
        return String::from_utf8(bytes)
            .map(Some)
            .map_err(|_| "not text".to_string());
    };
    let texts = (|| {
        Ok::<_, String>([
            read(&conflict.base)?,
            read(&conflict.ours)?,
            read(&conflict.theirs)?,
        ])
    })();
    return Ok(texts.unwrap_or([None, None, None]));
}

// MARK: - Trees

/// The repository's top, where paths in trees start
pub fn top_of(root: &Path) -> Result<PathBuf, String> {
    let prefix = workspace::get(root).prefix()?;
    if prefix.is_empty() {
        return Ok(root.to_path_buf());
    }
    return Ok(PathBuf::from(
        run_ok(root, &["rev-parse", "--show-toplevel"])?.trim(),
    ));
}

pub(super) fn merge_base(top: &Path, ours: &str, theirs: &str) -> Option<String> {
    return run(top, &["merge-base", ours, theirs])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
}

fn store_text(top: &Path, path: &str, text: &str) -> Result<String, String> {
    return git::store_bytes_at(top, path, text.as_bytes());
}

/// The blob of the other device's copy of `path` at `copy`: a page titled as it is with "(other device)" after, as
/// its name is marked, so "Garden plan (other device)" reads apart from "Garden plan" and a daily's
/// "2026-11-30 (other device)" reads "Monday, 30 November 2026 (other device)" like its row. Another file, or a page
/// whose frontmatter can't take a title, is copied as it is.
fn titled_copy(top: &Path, path: &str, copy: &str, blob: &str) -> Result<String, String> {
    if !names::is_page(path) {
        return Ok(blob.to_string());
    }
    let Some(text) =
        git::read_blob_bytes(top, blob)?.and_then(|bytes| String::from_utf8(bytes).ok())
    else {
        return Ok(blob.to_string());
    };
    let title = format!("{} ({COPY_LABEL})", title::read(path, &text).written);
    return match title::with_title(&text, title.trim(), false) {
        Ok(titled) => store_text(top, copy, &titled),
        Err(_) => Ok(blob.to_string()),
    };
}

/// What the other device's copy is marked with, in its name and its title
const COPY_LABEL: &str = "other device";

/// `tree` with each path set to its blob, or removed for `None`, built in an index of its own so the workspace's
/// staged state stays as it is
pub fn tree_with_entries(
    root: &Path,
    tree: &str,
    replaced: &[(String, Option<String>)],
) -> Result<String, String> {
    let top = top_of(root)?;
    let index = git::IndexFile::new(root)?;
    let run_in = |args: &[&str], input: Option<&[u8]>| -> Result<String, String> {
        let output = run_with_env(&top, args, input, &[index.env()])?;
        if !output.ok {
            return Err(output.stderr);
        }
        return Ok(output.stdout);
    };
    run_in(&["read-tree", tree], None)?;
    // An executable file stays one, as a merge in a terminal keeps it
    let executable = executables(&run_in(&["ls-files", "-s", "-z"], None)?);
    let mut info = Vec::new();
    for (path, blob) in replaced {
        let mode = if executable.contains(path) {
            "100755"
        } else {
            "100644"
        };
        let line = match blob {
            Some(blob) => format!("{mode} {blob}\t{path}\0"),
            None => format!("0 {}\t{path}\0", "0".repeat(40)),
        };
        info.extend_from_slice(line.as_bytes());
    }
    run_in(&["update-index", "-z", "--index-info"], Some(&info))?;
    return Ok(run_in(&["write-tree"], None)?.trim().to_string());
}

/// A free path beside `path` for the other device's copy, see `names::copy_name`: free in the merged `tree` and among
/// the files the choices add
fn copy_path(
    top: &Path,
    tree: &str,
    path: &str,
    replaced: &[(String, Option<String>)],
) -> Result<String, String> {
    let folder = names::parent(path);
    let listed = match folder {
        "" => tree.to_string(),
        folder => format!("{tree}:{folder}"),
    };
    let names_in_tree = run_ok(top, &["ls-tree", "-z", "--name-only", &listed])?;
    let added = replaced
        .iter()
        .filter(|(added, _)| names::parent(added) == folder)
        .map(|(added, _)| names::name_of(added));
    let taken: HashSet<String> = names_in_tree
        .split('\0')
        .filter(|name| !name.is_empty())
        .chain(added)
        .map(names::name_key)
        .collect();
    let name = names::copy_name(names::name_of(path), COPY_LABEL, |key| taken.contains(key));
    return Ok(names::join(folder, &name));
}
