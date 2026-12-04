//! When each page was made, in the index's `created` table, which a database view without a sort lists its rows by,
//! as Notion's does. Kioku saves a page by writing a new file and renaming it over the old one, so a file's birth
//! time says when it was last saved, and asking git per query is too slow. So the index looks a page's time up once,
//! when it first sees the file: the version that first added it, else, for a file in no version yet, its birth time
//! then. Kioku's own renames and moves carry the time to the new path (`carry`), and a page's time goes with its
//! entry. Like the rest of the index, it is a cache: rebuilt, the times come from the versions and files again.

use super::{sql, with_index};
use crate::environment::git;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// More paths than this are looked up in the whole history, which one `git log` reads at once, rather than each named
/// on the command line
const NAMED_PATHS: usize = 64;

/// Records when each page of `paths` the index holds and has no time for was made, by one look-up for all of them
pub(super) fn fill(conn: &Connection, root: &Path, paths: &[&str]) -> Result<(), String> {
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
    let mut insert = conn
        .prepare_cached("INSERT OR REPLACE INTO created (path, at) VALUES (?1, ?2)")
        .map_err(sql)?;
    for path in missing {
        let at = added
            .get(path)
            .copied()
            .or_else(|| birth_time(root, path))
            .unwrap_or(0);
        insert.execute(params![path, at]).map_err(sql)?;
    }
    return Ok(());
}

/// Gives each page Kioku moves, `(from, to)`, the time its old path had, before the move, so the index that next sees
/// the new path keeps when the page was made rather than looking it up as new. A time the old path has none for yet
/// is looked up first.
pub fn carry(root: &Path, moves: &[(String, String)]) -> Result<(), String> {
    if moves.is_empty() {
        return Ok(());
    }
    return with_index(root, |conn| {
        let froms: Vec<&str> = moves.iter().map(|(from, _)| from.as_str()).collect();
        let unindexed: Vec<&str> = {
            let mut indexed = conn
                .prepare_cached("SELECT 1 FROM created WHERE path = ?1")
                .map_err(sql)?;
            let mut list = Vec::new();
            for from in &froms {
                if indexed
                    .query_row(params![from], |_| Ok(()))
                    .optional()
                    .map_err(sql)?
                    .is_none()
                {
                    list.push(*from);
                }
            }
            list
        };
        let added = if unindexed.is_empty() {
            HashMap::new()
        } else {
            first_added(root, &unindexed)
        };
        let tx = conn.transaction().map_err(sql)?;
        for (from, to) in moves {
            let known: Option<i64> = tx
                .prepare_cached("SELECT at FROM created WHERE path = ?1")
                .and_then(|mut s| s.query_row(params![from], |r| r.get(0)).optional())
                .map_err(sql)?;
            let Some(at) = known
                .or_else(|| added.get(from.as_str()).copied())
                .or_else(|| birth_time(root, from))
            else {
                continue;
            };
            tx.execute(
                "INSERT OR REPLACE INTO created (path, at) VALUES (?1, ?2)",
                params![to, at],
            )
            .map_err(sql)?;
        }
        return tx.commit().map_err(sql);
    });
}

/// When the version that first added each of `paths` was made, in nanoseconds since the epoch, from one `git log`:
/// over the paths themselves for a few, else over the whole history. A file git saw renamed counts as added at its
/// new path then. Empty without versions, and for what git doesn't answer, so a page falls back to its file's time.
fn first_added(root: &Path, paths: &[&str]) -> HashMap<String, i64> {
    let mut found = HashMap::new();
    if !git::has_commits(root) {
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
    ];
    if paths.len() <= NAMED_PATHS {
        args.push("--");
        args.extend(paths.iter().copied());
    }
    // Paths as written, not as patterns, since a page's name may hold `*` or `[`
    let Ok(output) = git::run_with_env(root, &args, None, &[("GIT_LITERAL_PATHSPECS", "1")]) else {
        return found;
    };
    if !output.ok {
        return found;
    }
    // Newest first, so a file added, deleted and added again keeps its first adding
    for record in output.stdout.split('\x1e') {
        let mut fields = record.split('\0');
        let Some(at) = fields.next().and_then(|at| at.trim().parse::<i64>().ok()) else {
            continue;
        };
        for file in fields {
            let file = file.trim_start_matches('\n');
            if !file.is_empty() {
                found.insert(file.to_string(), at.saturating_mul(1_000_000_000));
            }
        }
    }
    let asked: HashSet<&str> = paths.iter().copied().collect();
    found.retain(|path, _| asked.contains(path.as_str()));
    return found;
}

/// When the file at `path` was made, as its file system tells, else when it was last changed, in nanoseconds
fn birth_time(root: &Path, path: &str) -> Option<i64> {
    let meta = fs::metadata(root.join(path)).ok()?;
    let time = meta.created().or_else(|_| meta.modified()).ok()?;
    return time
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_nanos() as i64);
}

#[cfg(test)]
mod tests {
    use super::first_added;
    use crate::environment::git;
    use crate::modules::database::query::{query_rows, RowQuery};
    use crate::modules::index::with_index;
    use crate::modules::pages::commands::rename_path;
    use crate::modules::testing::{opened, write_text};
    use std::fs;
    use std::path::Path;

    const SECOND: i64 = 1_000_000_000;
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
    fn rows_list_in_the_order_they_were_made_a_row_written_outside_after_older_ones() {
        let (dir, root) = books();
        assert_eq!(rows(&root), ["Piranesi", "Dune"]);
        // Written by another app, in no version yet, and first by its title
        fs::write(dir.path().join("Books/Aardvark.md"), "Burrows.\n").unwrap();
        assert_eq!(rows(&root), ["Piranesi", "Dune", "Aardvark"]);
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
