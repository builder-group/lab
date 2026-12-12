//! Budgets of the index on a big workspace, run on demand in a release build on a quiet Mac, see `docs/testing.md`:
//! `cargo test --release -p kioku --lib twenty_thousand_pages -- --ignored --nocapture`.
//!
//! The workspace is 20,000 pages in a git repository with one version of them all, as a workspace a person has used for
//! years: a database of 10,000 rows with a relation, a formula and rollups on the other side, and 10,000 notes of a few
//! hundred words in 200 folders. Each step runs several times and its median counts, against a budget from what a
//! person feels: a query or a search answered within a few frames, since the window adds its own time to draw it, and
//! a first open in seconds, which the opening screen shows progress for.

use super::*;
use crate::modules::database::query::{
    self, Calculation, Filter, FilterNode, FilterOp, GroupBy, RowPage, RowQuery, Sort,
    SortDirection,
};
use serde_json::json;
use std::process::Command;
use std::time::Instant;

const ROWS: usize = 10_000;
const NOTES: usize = 10_000;
const PILLARS: usize = 50;

/// The first build of the index of every page, with the times the pages were made from git, which the opening screen
/// shows progress for: about a second on an M-series Mac, with room for a slower one
const FIRST_BUILD: Duration = Duration::from_secs(3);
/// Opening the workspace again with its index: every page's stamp checked once, nothing read
const REOPEN: Duration = Duration::from_millis(100);
/// A view's query as the window asks it: within a few frames, since the window adds its own time to draw the rows
const QUERY: Duration = Duration::from_millis(50);
/// ⌘K's search of page text, once typing pauses
const SEARCH: Duration = Duration::from_millis(30);
/// A query or search of `kioku mcp`, which has no watcher and checks every page's stamp first: an agent's tool call
/// that waits no longer than its own round trip
const UNWATCHED_QUERY: Duration = Duration::from_millis(200);

const BUILD_RUNS: usize = 3;
const RUNS: usize = 7;

#[test]
#[ignore = "a budget, run on demand in release on a quiet Mac"]
fn twenty_thousand_pages() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let started = Instant::now();
    generate(&root);
    eprintln!(
        "generated {} pages and their version in {:?}",
        ROWS + NOTES + PILLARS,
        started.elapsed()
    );
    crate::modules::testing::opened(&root);
    let mut over = Vec::new();
    let mut check = |label: &str, runs: Vec<Duration>, budget: Duration| {
        let median = median(runs.clone());
        let slowest = runs.iter().max().copied().unwrap_or_default();
        eprintln!(
            "{label:<48} median {median:>10.1?}  slowest {slowest:>10.1?}  budget {budget:?}"
        );
        if median > budget {
            over.push(format!("{label}: {median:?} over {budget:?}"));
        }
    };

    // The first open of the workspace, from no index
    let index_file = workspace::local_dir(&root).unwrap().join("index.sqlite");
    let builds = (0..BUILD_RUNS)
        .map(|_| {
            for suffix in ["", "-wal", "-shm"] {
                let _ = fs::remove_file(format!("{}{suffix}", index_file.display()));
            }
            let mut conn = open(&root).unwrap();
            let start = Instant::now();
            refresh(&mut conn, &root, None).unwrap();
            return start.elapsed();
        })
        .collect();
    check("first index build", builds, FIRST_BUILD);

    // Opening again, as the app does with a watcher: the first read checks every stamp, the rest only what changed
    let reopens = (0..RUNS)
        .map(|_| {
            fresh::watch_started(&root);
            let start = Instant::now();
            read(&root, Scope::All, |_| Ok(())).unwrap();
            return start.elapsed();
        })
        .collect();
    check("open again with the index", reopens, REOPEN);

    for text in ["we", "weekly", "weekly review", "dopa", "author 42", "zzz"] {
        let runs = times(|| {
            let hits = read(&root, Scope::All, |conn| search(conn, text, 20)).unwrap();
            assert!(text == "zzz" || !hits.is_empty(), "{text:?} found nothing");
        });
        check(&format!("search {text:?}"), runs, SEARCH);
    }

    let rows = |filters: Vec<Filter>, sorts: Vec<Sort>| RowQuery {
        folder: "Rows".into(),
        path: None,
        filters: filters.into_iter().map(FilterNode::Condition).collect(),
        sorts,
        group_by: None,
        sub_group_by: None,
        offset: 0,
        // About a screen of rows and the margin the window fetches below it
        limit: 150,
        order: None,
        this: None,
        today: Some("2026-12-12".into()),
        search: None,
        calculate: vec![],
    };
    let first_window = rows(vec![], vec![]);
    let page = run_query(
        &root,
        "a view's first window, unsorted",
        &first_window,
        &mut check,
    );
    assert_eq!((page.matching, page.rows.len()), (ROWS as u32, 150));

    let by_rating = rows(vec![], vec![sort("Rating", SortDirection::Descending)]);
    run_query(&root, "sorted by a number", &by_rating, &mut check);
    let by_title = rows(vec![], vec![sort_title(SortDirection::Ascending)]);
    run_query(&root, "sorted by title", &by_title, &mut check);
    let not_done = rows(
        vec![filter("Status", FilterOp::IsNot, json!("Done"))],
        vec![sort("Due", SortDirection::Ascending)],
    );
    let page = run_query(
        &root,
        "filtered by a select, sorted by date",
        &not_done,
        &mut check,
    );
    assert_eq!(page.matching as usize, ROWS - ROWS / 3);
    // Scrolled half way down: the window reaches a screen and its margins on both sides
    let scrolled = RowQuery {
        offset: 4_900,
        limit: 230,
        ..by_rating.clone()
    };
    let page = run_query(
        &root,
        "scrolled to row 5,000, sorted",
        &scrolled,
        &mut check,
    );
    assert_eq!(page.rows.len(), 230);
    let near_end = RowQuery {
        offset: 9_700,
        limit: 230,
        ..not_done.clone()
    };
    run_query(
        &root,
        "scrolled past the filter's end",
        &near_end,
        &mut check,
    );
    let linked = rows(
        vec![filter("Pillar", FilterOp::Contains, json!("Pillar 7"))],
        vec![],
    );
    let page = run_query(&root, "relation contains", &linked, &mut check);
    assert_eq!(page.matching as usize, ROWS / PILLARS);
    let by_formula = rows(
        vec![filter("Score", FilterOp::Above, json!(14))],
        vec![sort("Score", SortDirection::Descending)],
    );
    run_query(
        &root,
        "filtered and sorted by a formula",
        &by_formula,
        &mut check,
    );
    let grouped = RowQuery {
        group_by: Some(GroupBy {
            property: Some("Status".into()),
            hide_empty: true,
            sort: None,
        }),
        ..rows(vec![], vec![])
    };
    let page = run_query(&root, "grouped by a select", &grouped, &mut check);
    assert_eq!(page.groups.map(|g| g.len()), Some(3));
    let searched = RowQuery {
        search: Some("author 42".into()),
        ..rows(vec![], vec![])
    };
    run_query(&root, "searched in the view", &searched, &mut check);
    let foot = RowQuery {
        calculate: vec![
            Calculation {
                property: Some("Rating".into()),
                function: "sum".into(),
            },
            Calculation {
                property: Some("Score".into()),
                function: "average".into(),
            },
        ],
        ..not_done.clone()
    };
    run_query(&root, "with a foot's sum and average", &foot, &mut check);
    let pillars = RowQuery {
        folder: "Pillars".into(),
        sorts: vec![sort("Average score", SortDirection::Descending)],
        ..rows(vec![], vec![])
    };
    let page = run_query(
        &root,
        "rollups over 10,000 reverse links, sorted",
        &pillars,
        &mut check,
    );
    assert_eq!(page.rows[0].properties["Count"], json!(ROWS / PILLARS));

    // `kioku mcp` has no watcher, so each of its queries checks every page's stamp first
    fresh::watch_stopped(&root);
    let unwatched = times(|| {
        query::rows(&root, &not_done).unwrap();
    });
    check(
        "a query without a watcher, as kioku mcp's",
        unwatched,
        UNWATCHED_QUERY,
    );
    let unwatched = times(|| {
        read(&root, Scope::All, |conn| search(conn, "weekly review", 20)).unwrap();
    });
    check(
        "a search without a watcher, as kioku mcp's",
        unwatched,
        UNWATCHED_QUERY,
    );

    assert!(over.is_empty(), "over budget:\n{}", over.join("\n"));
}

/// Times `query` as the window asks it, through one of the index's read connections, after a first run that may
/// bring the index up to date
fn run_query(
    root: &Path,
    label: &str,
    query: &RowQuery,
    check: &mut impl FnMut(&str, Vec<Duration>, Duration),
) -> RowPage {
    let page = query::rows(root, query).unwrap();
    let runs = times(|| {
        query::rows(root, query).unwrap();
    });
    check(label, runs, QUERY);
    return page;
}

fn times(mut work: impl FnMut()) -> Vec<Duration> {
    return (0..RUNS)
        .map(|_| {
            let start = Instant::now();
            work();
            return start.elapsed();
        })
        .collect();
}

fn median(mut runs: Vec<Duration>) -> Duration {
    runs.sort();
    return runs[runs.len() / 2];
}

fn filter(property: &str, op: FilterOp, value: Value) -> Filter {
    return Filter {
        property: Some(property.into()),
        op,
        value,
    };
}

fn sort(property: &str, direction: SortDirection) -> Sort {
    return Sort {
        property: Some(property.into()),
        direction,
    };
}

fn sort_title(direction: SortDirection) -> Sort {
    return Sort {
        property: None,
        direction,
    };
}

/// Writes the workspace into `root` and saves it as one version
fn generate(root: &Path) {
    let write = |path: &str, text: &str| {
        let full = root.join(path);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, text).unwrap();
    };
    write(
        "Rows/database.yaml",
        "properties:\n  - name: Status\n    type: select\n    options: [To read, Reading, Done]\n  - name: Rating\n    type: number\n  - name: Due\n    type: date\n  - name: Pillar\n    type: relation\n    database: Pillars\n    reverse: Rows\n  - name: Score\n    type: formula\n    formula: prop(\"Rating\") * 2 + length(prop(\"Author\"))\n",
    );
    write(
        "Pillars/database.yaml",
        "properties:\n  - name: Count\n    type: rollup\n    relation: Rows\n    property: title\n    function: count\n  - name: Average score\n    type: rollup\n    relation: Rows\n    property: Score\n    function: average\n",
    );
    for i in 0..PILLARS {
        write(&format!("Pillars/Pillar {i}.md"), "A pillar\n");
    }
    let statuses = ["To read", "Reading", "Done"];
    for i in 0..ROWS {
        write(
            &format!("Rows/Row {i}.md"),
            &format!(
                "---\nStatus: {}\nRating: {}\nDue: 2026-{:02}-{:02}\nAuthor: Author {}\nPillar: \"[[Pillar {}]]\"\n---\nNotes for row {i} with some words to search.\n",
                statuses[i % 3],
                i % 5,
                i % 12 + 1,
                i % 28 + 1,
                i % 97,
                i % PILLARS
            ),
        );
    }
    let words = [
        "week", "weekly", "review", "dopamine", "habit", "sleep", "project", "goal", "routine",
        "reading", "notes", "meeting", "plan", "health", "training", "journal", "ideas", "focus",
        "energy", "morning", "evening", "budget", "travel", "garden", "kitchen", "music",
    ];
    for i in 0..NOTES {
        let word = |n: usize| words[(i * 7 + n * 5 + n * n / 3) % words.len()];
        let mut body = format!("## {} {}\n\n", word(1), word(2));
        for n in 0..300 {
            body.push_str(word(n));
            body.push(if n % 15 == 14 { '\n' } else { ' ' });
        }
        write(
            &format!("Area {}/{} {} {i}.md", i % 200, word(3), word(4)),
            &format!("---\nTags: [{}, {}]\n---\n{body}\n", word(5), word(6)),
        );
    }
    let git = |args: &[&str]| {
        let out = Command::new("git")
            .args([
                "-c",
                "user.name=Kioku",
                "-c",
                "user.email=kioku@example.com",
            ])
            .args(args)
            .current_dir(root)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    git(&["init", "-q"]);
    git(&["add", "-A"]);
    git(&["commit", "-q", "-m", "Start"]);
}
