//! What Trash is read from: the deleted files of one batch, a version's or those not in a version yet, grouped by
//! the page or database each deletion took, and the versions that deleted pages, newest first.

use crate::environment::git::{self, FileState};
use crate::environment::workspace;
use crate::modules::files::layout::DATABASE_FILE;
use crate::modules::files::names::{is_page, join, name_of, parent, strip_md};
use crate::modules::files::trust::{self, Origin};
use std::collections::HashSet;
use std::path::Path;
use std::sync::{Arc, Mutex};

/// A deleted file and where its bytes are kept
#[derive(Debug, Clone, PartialEq)]
pub struct Gone {
    pub path: String,
    /// A blob id, or a spec such as `HEAD:<path>` for a file deleted outside Kioku
    pub blob: String,
    /// Who deleted it, for a deletion not in a version yet; `You` in a version
    pub origin: Origin,
    /// Its blob in the last version, for a deletion not in a version yet
    pub head: Option<String>,
}

/// What one deletion took: a page with its folder of subpages and files, or a database's folder
#[derive(Debug, Clone, PartialEq)]
pub struct Group {
    /// The page's path, or the database's folder
    pub path: String,
    pub is_database: bool,
    /// The page or the database's `database.yaml` first, then what was below it
    pub files: Vec<Gone>,
}

impl Group {
    /// The file that names the group: the page, or the database's `database.yaml`
    pub fn main(&self) -> &Gone {
        return &self.files[0];
    }

    /// Pages and rows that went with it
    pub fn pages_inside(&self) -> usize {
        return self.files[1..].iter().filter(|f| is_page(&f.path)).count();
    }
}

/// The path of a group's own file: the page, or a database's `database.yaml`
pub fn main_path(path: &str, is_database: bool) -> String {
    return if is_database {
        join(path, DATABASE_FILE)
    } else {
        path.to_string()
    };
}

/// Whether `file` is below the page or database at `group`: in the page's folder of subpages and files, or in the
/// database's folder
pub fn is_below(file: &str, group: &str, is_database: bool) -> bool {
    let folder = if is_database { group } else { strip_md(group) };
    return file
        .strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'));
}

/// The deleted files of one batch, grouped by the page or database that took them. A page or database deleted with
/// one above it belongs to that one's group, and files that belong to neither, such as an image taken out of a page,
/// to none. Groups come in path order.
pub fn groups(gone: Vec<Gone>) -> Vec<Group> {
    let mut roots: Vec<(String, bool)> = gone
        .iter()
        .filter(|g| !is_hidden(&g.path))
        .filter_map(|g| group_of(&g.path))
        .collect();
    roots.sort_by(|(a, _), (b, _)| {
        a.matches('/')
            .count()
            .cmp(&b.matches('/').count())
            .then(a.cmp(b))
    });
    let mut kept: Vec<(String, bool)> = Vec::new();
    for (path, is_database) in roots {
        if !kept.iter().any(|(k, k_db)| is_below(&path, k, *k_db)) {
            kept.push((path, is_database));
        }
    }
    kept.sort();
    return kept
        .into_iter()
        .map(|(path, is_database)| {
            let main = main_path(&path, is_database);
            let mut files: Vec<Gone> = gone
                .iter()
                .filter(|g| g.path == main || is_below(&g.path, &path, is_database))
                .cloned()
                .collect();
            files.sort_by(|a, b| {
                (a.path != main)
                    .cmp(&(b.path != main))
                    .then(a.path.cmp(&b.path))
            });
            return Group {
                path,
                is_database,
                files,
            };
        })
        .collect();
}

/// The page or database a deleted file names: a page, or the folder of a `database.yaml`
fn group_of(path: &str) -> Option<(String, bool)> {
    if is_page(path) {
        return Some((path.to_string(), false));
    }
    if name_of(path) == DATABASE_FILE && !parent(path).is_empty() {
        return Some((parent(path).to_string(), true));
    }
    return None;
}

fn is_hidden(path: &str) -> bool {
    return path.split('/').any(|part| part.starts_with('.'));
}

/// The deletions not in a version yet: the person's and agents' deletes, which the trust record keeps, and files
/// deleted outside Kioku. A rename or move isn't one, so the person's deletions that keep nothing are left out, and
/// so is an outside deletion whose content is now at another path.
pub fn pending(root: &Path) -> Result<Vec<Group>, String> {
    let changes = trust::changes(root)?;
    let arrived: HashSet<&str> = changes.iter().filter_map(|c| c.id.as_deref()).collect();
    let gone = changes
        .iter()
        .filter(|c| c.state == FileState::Deleted)
        .filter_map(|c| {
            let base = c.base.clone()?;
            let keeps_blob = !base.contains(':');
            let is_moved = c.head().is_some_and(|head| arrived.contains(head));
            let counts = match c.origin {
                Origin::You => keeps_blob,
                Origin::Outside => !is_moved,
            };
            return counts.then(|| Gone {
                path: c.path.clone(),
                blob: base,
                origin: c.origin,
                head: c.head().map(String::from),
            });
        })
        .collect();
    return Ok(groups(gone));
}

/// A deletion saved in a version
#[derive(Debug, Clone, PartialEq)]
pub struct Deletion {
    pub version: String,
    /// The version's time, Unix seconds
    pub time: i64,
    /// Agents whose writes the version holds, from its `Kioku-Agent:` trailers
    pub agents: Vec<String>,
    /// The version's message
    pub message: String,
    pub group: Group,
}

// Each version starts with \x1e and ends its fields with \x1f and a NUL, then lists its files, as `--raw -z` writes
// them: `:<modes> <old blob> <new blob> <status>`, NUL, the path, and for a rename a NUL and the new path
const LOG_FORMAT: &str =
    "--format=%x1e%H%x1f%at%x1f%(trailers:key=Kioku-Agent,valueonly,separator=%x1d)%x1f%s%x1f";

/// The last log of deletions by the version it was read at, kept in the workspace's entry of the registry
#[derive(Default)]
struct DeletionLog(Mutex<Option<(String, Arc<String>)>>);

/// The output of `git log` with `args`, read again only when HEAD moved, since it walks the whole history and
/// Trash lists every time it opens
fn deletion_log(root: &Path, args: &[&str]) -> Result<Arc<String>, String> {
    let head = git::rev(root, "HEAD")?.unwrap_or_default();
    let log = workspace::get(root).state::<DeletionLog>();
    let mut kept = log.0.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, out)) = kept.as_ref().filter(|(at, _)| *at == head) {
        return Ok(out.clone());
    }
    let out = Arc::new(git::run_ok(root, args)?);
    *kept = Some((head, out.clone()));
    return Ok(out);
}

/// The deletions in versions, newest first, at most `limit`. A page or database counts only while that deletion is
/// the last change history has of its file: one added, renamed or deleted again in a later version, or in `seen`,
/// counts from there.
pub fn in_history(
    root: &Path,
    mut seen: HashSet<String>,
    limit: usize,
) -> Result<Vec<Deletion>, String> {
    if !git::try_has_commits(root)? {
        return Ok(Vec::new());
    }
    let mut args = vec![
        "log",
        "-z",
        "--raw",
        "--no-abbrev",
        "--relative",
        "-M",
        "--diff-filter=ADR",
        LOG_FORMAT,
    ];
    if !workspace::get(root).prefix()?.is_empty() {
        args.extend(["--", "."]);
    }
    let out = deletion_log(root, &args)?;
    let mut deletions = Vec::new();
    for record in out.split('\x1e').skip(1) {
        let (header, body) = record.split_once('\0').unwrap_or((record, ""));
        let fields: Vec<&str> = header.split('\x1f').collect();
        let (Some(version), Some(time)) = (fields.first(), fields.get(1)) else {
            continue;
        };
        let agents: Vec<String> = fields
            .get(2)
            .map(|t| {
                t.split('\x1d')
                    .map(str::trim)
                    .filter(|a| !a.is_empty())
                    .map(String::from)
                    .collect()
            })
            .unwrap_or_default();
        let events = raw_files(body);
        let gone = events
            .iter()
            .filter(|e| e.status == 'D')
            .map(|e| Gone {
                path: e.path.clone(),
                blob: e.old.clone(),
                origin: Origin::You,
                head: None,
            })
            .collect();
        for group in groups(gone) {
            if seen.contains(&main_path(&group.path, group.is_database)) {
                continue;
            }
            deletions.push(Deletion {
                version: version.to_string(),
                time: time.parse().unwrap_or(0),
                agents: agents_of(&agents),
                message: fields.get(3).unwrap_or(&"").to_string(),
                group,
            });
            if deletions.len() >= limit {
                return Ok(deletions);
            }
        }
        seen.extend(events.into_iter().map(|e| e.path));
    }
    return Ok(deletions);
}

fn agents_of(agents: &[String]) -> Vec<String> {
    let mut unique: Vec<String> = Vec::new();
    for agent in agents {
        if !unique.contains(agent) {
            unique.push(agent.clone());
        }
    }
    return unique;
}

/// The files one version deleted, for restoring or forgetting one of its groups
pub fn deleted_in(root: &Path, version: &str) -> Result<Vec<Gone>, String> {
    let args = [
        "diff-tree",
        "-r",
        "-z",
        "--raw",
        "--no-abbrev",
        "--no-commit-id",
        "--relative",
        "-M",
        "--diff-filter=D",
        version,
    ];
    let out = git::run_ok(root, &args)?;
    return Ok(raw_files(&out)
        .into_iter()
        .filter(|e| e.status == 'D')
        .map(|e| Gone {
            path: e.path,
            blob: e.old,
            origin: Origin::You,
            head: None,
        })
        .collect());
}

/// One path of a version's `--raw` list. A rename is two: its old path as `R` and its new one as `A`.
struct RawFile {
    status: char,
    path: String,
    old: String,
}

fn raw_files(body: &str) -> Vec<RawFile> {
    let mut files = Vec::new();
    let mut parts = body.split('\0').map(|p| p.trim_start_matches('\n'));
    while let Some(part) = parts.next() {
        let Some(meta) = part.strip_prefix(':') else {
            continue;
        };
        let fields: Vec<&str> = meta.split(' ').collect();
        let (Some(old), Some(status)) = (fields.get(2), fields.get(4)) else {
            continue;
        };
        let status = status.chars().next().unwrap_or('M');
        let Some(path) = parts.next() else {
            break;
        };
        files.push(RawFile {
            status,
            path: path.to_string(),
            old: old.to_string(),
        });
        if status == 'R' || status == 'C' {
            let Some(to) = parts.next() else {
                break;
            };
            files.push(RawFile {
                status: 'A',
                path: to.to_string(),
                old: String::new(),
            });
        }
    }
    return files;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gone(path: &str) -> Gone {
        return Gone {
            path: path.to_string(),
            blob: format!("blob of {path}"),
            origin: Origin::You,
            head: None,
        };
    }

    fn summary(groups: &[Group]) -> Vec<(String, Vec<String>)> {
        return groups
            .iter()
            .map(|g| {
                let files = g.files.iter().map(|f| f.path.clone()).collect();
                return (g.path.clone(), files);
            })
            .collect();
    }

    #[test]
    fn a_page_groups_with_its_subpages_files_and_databases() {
        let batch = vec![
            gone("Trips/Lisbon/photo.png"),
            gone("Trips.md"),
            gone("Trips/Lisbon.md"),
            gone("Trips/Places/database.yaml"),
            gone("Trips/Places/Belem.md"),
            gone("Notes/Loose.md"),
            gone("Garden/plan.png"),
        ];
        assert_eq!(
            summary(&groups(batch)),
            vec![
                (
                    "Notes/Loose.md".to_string(),
                    vec!["Notes/Loose.md".to_string()]
                ),
                (
                    "Trips.md".to_string(),
                    vec![
                        "Trips.md".to_string(),
                        "Trips/Lisbon.md".to_string(),
                        "Trips/Lisbon/photo.png".to_string(),
                        "Trips/Places/Belem.md".to_string(),
                        "Trips/Places/database.yaml".to_string(),
                    ]
                ),
            ]
        );
    }

    #[test]
    fn a_database_groups_by_its_folder() {
        let batch = vec![gone("Reading/Dune.md"), gone("Reading/database.yaml")];
        let groups = groups(batch);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].path, "Reading");
        assert!(groups[0].is_database);
        assert_eq!(groups[0].main().path, "Reading/database.yaml");
        assert_eq!(groups[0].pages_inside(), 1);
    }

    #[test]
    fn a_rename_reads_as_a_path_left_and_one_arrived() {
        let old = "a".repeat(40);
        let new = "b".repeat(40);
        let zero = "0".repeat(40);
        let body = format!(
            "\n:100644 000000 {old} {zero} D\0Gone.md\0:100644 100644 {old} {new} R090\0Old.md\0New.md\0"
        );
        let files: Vec<(char, String)> = raw_files(&body)
            .into_iter()
            .map(|f| (f.status, f.path))
            .collect();
        assert_eq!(
            files,
            vec![
                ('D', "Gone.md".to_string()),
                ('R', "Old.md".to_string()),
                ('A', "New.md".to_string())
            ]
        );
    }
}
