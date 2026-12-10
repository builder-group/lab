//! When each page was made, which a database view lists rows its sorts tie by, as Notion's does, and a `created`
//! property shows. A page's `created:` says it first, as an import writes it from its source's record
//! (`kioku_format::frontmatter::created`), and the index keeps it with the page's entry (`recorded`). Without one, the
//! index's `created` table holds the time. Kioku saves a page by writing a new file and renaming it over the old one,
//! so a file's birth time says when it was last saved, and asking git per query is too slow. So the index looks a
//! page's time up once, when it first sees the file: the version that first added it, else, for a file in no version
//! yet, its birth time then. A page Kioku makes gets the time it made it (`made_now`), its own renames and moves carry
//! the time to the new path (`before_move`, `carry`), and a page's time goes with its entry. Like the rest of the
//! index, it is a cache: rebuilt, the times come from the pages, versions and files again.

use super::{sql, with_index};
use crate::environment::git;
use chrono::Local;
use kioku_format::frontmatter;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// When each page was made, as SQL over `pages`, in nanoseconds since the epoch: its `created:`, else the `created`
/// table's time; NULL for a page with neither yet
pub const MADE_AT: &str =
    "coalesce(pages.created, (SELECT at FROM created WHERE created.path = pages.path))";

/// When the page at `path` was made, in nanoseconds since the epoch, `None` while the index has no time for it
pub fn made_at(conn: &Connection, path: &str) -> Result<Option<i64>, String> {
    let sql_text = format!("SELECT {MADE_AT} FROM pages WHERE path = ?1");
    let made: Option<Option<i64>> = conn
        .prepare_cached(&sql_text)
        .and_then(|mut made| made.query_row(params![path], |r| r.get(0)).optional())
        .map_err(sql)?;
    return Ok(made.flatten());
}

/// When a page's `created:` says it was made, its day's start for a day, in local time, in nanoseconds since the
/// epoch
pub fn recorded(properties: &Map<String, Value>) -> Option<i64> {
    let made = frontmatter::created(properties)?;
    return made
        .start
        .and_local_timezone(Local)
        .earliest()?
        .timestamp_nanos_opt();
}

/// More paths than this are looked up in all of the workspace's history, which one `git log` reads at once, rather
/// than each named on the command line
const NAMED_PATHS: usize = 64;

/// Records when each page of `paths` the index holds and has no time for was made, by one look-up for all of them.
/// Run after the refresh's transaction, so git runs while the index is free to write; a page dropped meanwhile gets no
/// time, and one Kioku made or moved meanwhile keeps the one it was given.
pub(super) fn fill(conn: &mut Connection, root: &Path, paths: &[&str]) -> Result<(), String> {
    let mut missing = Vec::new();
    {
        let mut lacking = conn
            .prepare_cached(
                "SELECT 1 FROM pages WHERE path = ?1 AND NOT EXISTS (SELECT 1 FROM created WHERE path = ?1)",
            )
            .map_err(sql)?;
        for path in paths {
            let is_lacking = lacking
                .query_row(params![path], |_| Ok(()))
                .optional()
                .map_err(sql)?
                .is_some();
            if is_lacking {
                missing.push(*path);
            }
        }
    }
    if missing.is_empty() {
        return Ok(());
    }
    let added = first_added(root, &missing);
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    {
        let mut insert = tx
            .prepare_cached(
                "INSERT OR IGNORE INTO created (path, at) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM pages WHERE path = ?1)",
            )
            .map_err(sql)?;
        for path in missing {
            let at = added
                .get(path)
                .copied()
                .or_else(|| birth_time(root, path))
                .unwrap_or(0);
            insert.execute(params![path, at]).map_err(sql)?;
        }
    }
    return tx.commit().map_err(sql);
}

/// The time each page Kioku moves, `(from, to)`, has at its old path, for `carry` once the move is made: the index's,
/// else looked up as `fill` does
pub fn before_move(root: &Path, moves: &[(String, String)]) -> Result<Vec<(String, i64)>, String> {
    if moves.is_empty() {
        return Ok(Vec::new());
    }
    return with_index(root, |conn| {
        let mut known = HashMap::new();
        {
            let mut indexed = conn
                .prepare_cached("SELECT at FROM created WHERE path = ?1")
                .map_err(sql)?;
            for (from, _) in moves {
                let at: Option<i64> = indexed
                    .query_row(params![from], |r| r.get(0))
                    .optional()
                    .map_err(sql)?;
                if let Some(at) = at {
                    known.insert(from.as_str(), at);
                }
            }
        }
        let unindexed: Vec<&str> = moves
            .iter()
            .map(|(from, _)| from.as_str())
            .filter(|from| !known.contains_key(from))
            .collect();
        let added = first_added(root, &unindexed);
        let times = moves
            .iter()
            .filter_map(|(from, to)| {
                let at = known
                    .get(from.as_str())
                    .copied()
                    .or_else(|| added.get(from.as_str()).copied())
                    .or_else(|| birth_time(root, from))?;
                return Some((to.clone(), at));
            })
            .collect();
        return Ok(times);
    });
}

/// Gives each moved page, `(to, at)`, the time `before_move` read, once the move is made, so the index keeps when the
/// page was made rather than looking it up as new, also where it saw the new path first
pub fn carry(root: &Path, times: &[(String, i64)]) -> Result<(), String> {
    if times.is_empty() {
        return Ok(());
    }
    return with_index(root, |conn| {
        let tx = conn.transaction().map_err(sql)?;
        for (to, at) in times {
            tx.execute(
                "INSERT OR REPLACE INTO created (path, at) VALUES (?1, ?2)",
                params![to, at],
            )
            .map_err(sql)?;
        }
        return tx.commit().map_err(sql);
    });
}

/// Gives the pages at `paths`, which Kioku just made, this time, so the index needn't ask git about them when it
/// first sees them: a page Kioku makes is in no version yet
pub fn made_now(root: &Path, paths: &[String]) -> Result<(), String> {
    let now = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos() as i64);
    let times: Vec<(String, i64)> = paths.iter().map(|path| (path.clone(), now)).collect();
    return carry(root, &times);
}

/// When the version that first added each of `paths` was made, in nanoseconds since the epoch, from one `git log`
/// over those of them the last version holds, which one `git ls-tree` tells, so a page in no version costs no walk of
/// the history. It names the paths for a few, else the workspace's folder, so a workspace inside a larger repository
/// doesn't read the rest's history. A file git saw renamed counts as added at its new path then. Empty without
/// versions, and for what git doesn't answer, so a page falls back to its file's time.
fn first_added(root: &Path, paths: &[&str]) -> HashMap<String, i64> {
    let mut found = HashMap::new();
    if paths.is_empty() || !git::has_commits(root) {
        return found;
    }
    let saved = in_last_version(root, paths);
    let paths: Vec<&str> = paths
        .iter()
        .copied()
        .filter(|p| saved.contains(*p))
        .collect();
    if paths.is_empty() {
        return found;
    }
    let mut args = vec![
        "log",
        "-z",
        "--format=%x1e%at",
        "--name-only",
        "--diff-filter=A",
        "--no-renames",
        "--relative",
        "--",
    ];
    args.extend(named_or_all(&paths));
    let Some(stdout) = literal(root, &args) else {
        return found;
    };
    // Newest first, so a file added, deleted and added again keeps its first adding
    for record in stdout.split('\x1e') {
        let mut fields = record.split('\0');
        let Some(at) = fields.next().and_then(|at| at.trim().parse::<i64>().ok()) else {
            continue;
        };
        for file in fields {
            let file = file.trim_start_matches('\n');
            if !file.is_empty() {
                found.insert(file.to_string(), at.saturating_mul(SECOND));
            }
        }
    }
    let asked: HashSet<&str> = paths.iter().copied().collect();
    found.retain(|path, _| asked.contains(path.as_str()));
    return found;
}

/// Which of `paths` the last version holds
fn in_last_version(root: &Path, paths: &[&str]) -> HashSet<String> {
    let mut args = vec!["ls-tree", "-r", "-z", "--name-only", "HEAD", "--"];
    args.extend(named_or_all(paths));
    return literal(root, &args).map_or_else(HashSet::new, |stdout| {
        stdout
            .split('\0')
            .filter(|p| !p.is_empty())
            .map(str::to_string)
            .collect()
    });
}

/// The paths a git command names: these, or the workspace's folder for more than a command line names
fn named_or_all<'a>(paths: &[&'a str]) -> Vec<&'a str> {
    if paths.len() <= NAMED_PATHS {
        return paths.to_vec();
    }
    return vec!["."];
}

/// What git prints for `args`, `None` when it fails. Paths as written, not as patterns, since a page's name may hold
/// `*` or `[`.
fn literal(root: &Path, args: &[&str]) -> Option<String> {
    let output = git::run_with_env(root, args, None, &[("GIT_LITERAL_PATHSPECS", "1")]).ok()?;
    return output.ok.then_some(output.stdout);
}

/// When the file at `path` was made, as its file system tells, else when it was last changed, in nanoseconds, so
/// rows made within a second keep the order they were made in
fn birth_time(root: &Path, path: &str) -> Option<i64> {
    let meta = fs::metadata(root.join(path)).ok()?;
    let time = meta.created().or_else(|_| meta.modified()).ok()?;
    return time
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_nanos() as i64);
}

const SECOND: i64 = 1_000_000_000;

#[cfg(test)]
mod tests {
    use super::{first_added, in_last_version, SECOND};
    use crate::environment::git;
    use crate::modules::database::query::{query_rows, RowQuery};
    use crate::modules::index::with_index;
    use crate::modules::pages::commands::rename_path;
    use crate::modules::testing::{opened, write_text};
    use std::fs;
    use std::path::Path;

    // 2020-01-01 and 2021-01-01, UTC
    const IN_2020: i64 = 1_577_836_800;
    const IN_2021: i64 = 1_609_459_200;

    /// A workspace whose Books database holds Piranesi, added in a version of 2020, and Dune, of 2021
    fn books() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        opened(dir.path());
        let write = |path: &str, text: &str| {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        };
        write("Books/database.yaml", "properties: []\n");
        write("Books/Piranesi.md", "Halls.\n");
        commit(dir.path(), IN_2020);
        write("Books/Dune.md", "Sand.\n");
        commit(dir.path(), IN_2021);
        return (dir, root);
    }

    fn commit(root: &Path, at: i64) {
        assert!(git::run(root, &["add", "-A"]).unwrap().ok);
        let date = format!("@{at} +0000");
        let output = git::run_with_env(
            root,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.com",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-qm",
                "Add",
            ],
            None,
            &[("GIT_AUTHOR_DATE", &date), ("GIT_COMMITTER_DATE", &date)],
        )
        .unwrap();
        assert!(output.ok, "{}", output.stderr);
    }

    fn rows(root: &str) -> Vec<String> {
        let query = RowQuery {
            folder: "Books".into(),
            path: None,
            filters: vec![],
            sorts: vec![],
            group_by: None,
            sub_group: None,
            order: None,
            offset: 0,
            limit: 100,
            this: None,
            today: None,
            search: None,
            calculate: vec![],
        };
        let root = Path::new(root);
        let page = with_index(root, |conn| query_rows(conn, root, &query)).unwrap();
        return page.rows.into_iter().map(|row| row.title).collect();
    }

    #[test]
    fn a_page_was_made_when_the_first_version_added_it_by_one_look_up_for_few_or_many() {
        let (dir, _) = books();
        let few = ["Books/Piranesi.md", "Books/Dune.md", "Books/Unsaved.md"];
        let expected = [
            ("Books/Piranesi.md".to_string(), IN_2020 * SECOND),
            ("Books/Dune.md".to_string(), IN_2021 * SECOND),
        ]
        .into_iter()
        .collect();
        assert_eq!(first_added(dir.path(), &few), expected);
        // More paths than a command line names are looked up in the whole history
        let names: Vec<String> = (0..100).map(|i| format!("Books/Other {i}.md")).collect();
        let many: Vec<&str> = few
            .iter()
            .copied()
            .chain(names.iter().map(String::as_str))
            .collect();
        assert_eq!(first_added(dir.path(), &many), expected);
    }

    #[test]
    fn a_workspace_inside_a_larger_repository_looks_up_its_own_pages() {
        let outer = tempfile::tempdir().unwrap();
        assert!(git::run(outer.path(), &["init", "-q"]).unwrap().ok);
        let root = outer.path().join("notes");
        fs::create_dir_all(root.join("Books")).unwrap();
        fs::write(root.join("Books/Dune.md"), "Sand.\n").unwrap();
        commit(outer.path(), IN_2020);
        fs::write(outer.path().join("Dune.md"), "Another Dune.\n").unwrap();
        commit(outer.path(), IN_2021);
        fs::write(root.join("Books/Unsaved.md"), "New.\n").unwrap();

        let expected = [("Books/Dune.md".to_string(), IN_2020 * SECOND)]
            .into_iter()
            .collect();
        let names: Vec<String> = (0..100).map(|i| format!("Books/Other {i}.md")).collect();
        let many: Vec<&str> = ["Books/Dune.md", "Books/Unsaved.md", "Dune.md"]
            .into_iter()
            .chain(names.iter().map(String::as_str))
            .collect();
        assert_eq!(first_added(&root, &many[..3]), expected);
        assert_eq!(first_added(&root, &many), expected);
    }

    #[test]
    fn a_page_in_no_version_is_never_looked_up_in_the_history() {
        let (dir, _) = books();
        fs::write(dir.path().join("Books/Aardvark.md"), "Burrows.\n").unwrap();
        assert!(
            in_last_version(dir.path(), &["Books/Aardvark.md", "Books/Dune.md"])
                .into_iter()
                .eq(["Books/Dune.md".to_string()])
        );
        assert!(first_added(dir.path(), &["Books/Aardvark.md"]).is_empty());
    }

    #[test]
    fn rows_list_in_the_order_they_were_made_a_row_written_outside_after_older_ones() {
        let (dir, root) = books();
        assert_eq!(rows(&root), ["Piranesi", "Dune"]);
        // Written by another app, in no version yet, and first by its title
        fs::write(dir.path().join("Books/Aardvark.md"), "Burrows.\n").unwrap();
        assert_eq!(rows(&root), ["Piranesi", "Dune", "Aardvark"]);
    }

    #[test]
    fn a_rows_created_key_says_when_it_was_made_before_its_version_does() {
        let (dir, root) = books();
        fs::write(
            dir.path().join("Books/Dune.md"),
            "---\ncreated: 2019-06-01\n---\nSand.\n",
        )
        .unwrap();
        assert_eq!(rows(&root), ["Dune", "Piranesi"]);
        // Without the key, the version that added it says again
        fs::write(dir.path().join("Books/Dune.md"), "Sand.\n").unwrap();
        assert_eq!(rows(&root), ["Piranesi", "Dune"]);
    }

    #[test]
    fn a_row_kioku_renames_keeps_when_it_was_made() {
        let (_dir, root) = books();
        assert_eq!(rows(&root), ["Piranesi", "Dune"]);
        rename_path(
            root.clone(),
            "Books/Piranesi.md".into(),
            "Books/Zanzibar.md".into(),
        )
        .unwrap();
        assert_eq!(rows(&root), ["Zanzibar", "Dune"]);
    }
}
