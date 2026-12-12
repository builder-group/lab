//! What `apply` keeps when its process dies mid-write, and when two writers change one page at once, each in a
//! process of its own as the window and `kioku mcp` are. A test that needs a second process runs this test binary
//! again on one of the `*_child` tests, which do nothing without `CHILD`.

use super::{apply_one, Author, Base, Done, Merge, Op, Wrote};
use crate::common::ErrorKind;
use crate::environment::workspace;
use crate::modules::agents::tools::{self, EditPageArgs, ReadPageArgs};
use crate::modules::index::{self, Scope};
use crate::modules::pages::commands::{save_page, write_text};
use crate::modules::testing::{agent, agent_write, credits_of, opened, Edit};
use crate::modules::workspace::WorkspaceStart;
use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// The workspace a child test works in; without it, a child test does nothing
const CHILD: &str = "KIOKU_DURABILITY_CHILD";
/// What a writer child is: `window` or `agent`
const ROLE: &str = "KIOKU_DURABILITY_ROLE";

/// Runs the child test `name` of this module in a process of its own on `root`
fn spawn_child(name: &str, root: &Path, role: &str) -> Child {
    return Command::new(std::env::current_exe().unwrap())
        .args([
            &format!("modules::pages::apply::durability::{name}"),
            "--exact",
            "--ignored",
            "--nocapture",
            "--test-threads=1",
        ])
        .env(CHILD, root)
        .env(ROLE, role)
        .env("KIOKU_STATE_DIR", root.with_extension("state"))
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
}

/// The lines a child prints, as they come
fn lines_of(child: &mut Child) -> mpsc::Receiver<String> {
    let (send, lines) = mpsc::channel();
    let stdout = child.stdout.take().unwrap();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            // The test harness's `test <name> ... ` comes before the first line, without a line break
            let line = match line.split_once(" ... ") {
                Some((_, after)) => after.to_string(),
                None => line,
            };
            if send.send(line).is_err() {
                return;
            }
        }
    });
    return lines;
}

fn child_root() -> Option<PathBuf> {
    return std::env::var_os(CHILD).map(PathBuf::from);
}

// Crash mid-write

/// What `crash_child` says before each op
const OPS: [&str; 3] = ["write", "agent", "rename"];
const LINKS: usize = 200;
const BIG_LINES: usize = 20_000;
const TARGET_TEXT: &str = "The page the links name\n";

/// The big page's text at `version`, about 700 KB, so its write and sync take long enough to be killed in
fn big(version: usize) -> String {
    let mut text = format!("---\nversion: {version}\n---\n# Big\n\nv{version}bigmark\n\n");
    for line in 0..BIG_LINES {
        text.push_str(&format!(
            "Line {line} of version {version}, long enough to matter.\n"
        ));
    }
    return text;
}

fn small(version: usize) -> String {
    return format!("---\nversion: {version}\n---\nv{version}agentmark\n\nAn agent's note.\n");
}

fn link(i: usize, target: &str) -> String {
    return format!("Link {i}\n\nSee [[{target}]] for more.\n");
}

fn version_of(text: &str) -> usize {
    return text
        .lines()
        .find_map(|line| line.strip_prefix("version: "))
        .and_then(|n| n.parse().ok())
        .unwrap_or_else(|| panic!("no version in {:?}", &text[..text.len().min(80)]));
}

/// The target's name now, and the other one it is renamed to next
fn target_names(root: &Path) -> (&'static str, &'static str) {
    return if root.join("Target.md").exists() {
        ("Target", "Renamed")
    } else {
        ("Renamed", "Target")
    };
}

/// The child the crash test kills: the person's save of a big page, an agent's write and a rename that 200 pages
/// link to, over and over through `apply`, saying which before each
#[test]
#[ignore = "the child process of crash_mid_write_keeps_every_file_whole"]
fn crash_child() {
    let Some(root) = child_root() else {
        return;
    };
    for op in OPS.iter().cycle() {
        println!("{op}");
        match *op {
            "write" => {
                let now = fs::read_to_string(root.join("Big.md")).unwrap();
                let op = Op::Write {
                    path: "Big.md".into(),
                    text: big(version_of(&now) + 1),
                    base: Base::Text(now),
                    merge: Merge::KeepNew,
                };
                apply_one(&root, &Author::You, op).unwrap();
            }
            "agent" => {
                let now = fs::read_to_string(root.join("Agent.md")).unwrap();
                let base =
                    crate::modules::changes::agent_edits::disk_blob(&root, "Agent.md").unwrap();
                let edit = Edit::Text {
                    base,
                    text: small(version_of(&now) + 1),
                };
                agent_write(&root, &agent("crash"), "Agent.md", edit, "Why", None).unwrap();
            }
            _ => {
                let (from, to) = target_names(&root);
                let op = Op::Rename {
                    from: format!("{from}.md"),
                    to: format!("{to}.md"),
                };
                apply_one(&root, &Author::You, op).unwrap();
            }
        }
    }
}

/// Kills a process running `apply` in a loop with SIGKILL at spread delays, then opens the workspace as the app does
/// and checks that every file is whole, as it was or as it is now, that no write's hidden file is left, that the lock
/// is free, and that the index finds what the files hold. `cargo test -p kioku --lib crash_mid_write -- --ignored
/// --nocapture` prints where the kills landed.
///
/// A rename moves its page before it rewrites the links to it, so a kill between the two leaves the links naming the
/// old name, with every file whole. The test prints how often, and finishes such a rename as the person would.
#[test]
#[ignore = "kills a child process dozens of times, about half a minute"]
fn crash_mid_write_keeps_every_file_whole() {
    const KILLS: usize = 36;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("Workspace");
    fs::create_dir(&root).unwrap();
    let root = root.canonicalize().unwrap();
    opened(&root);
    let base = root.to_string_lossy().to_string();
    write_text(base.clone(), "Big.md".into(), big(0), None).unwrap();
    write_text(base.clone(), "Agent.md".into(), small(0), None).unwrap();
    write_text(base.clone(), "Target.md".into(), TARGET_TEXT.into(), None).unwrap();
    for i in 0..LINKS {
        let path = format!("Links/Link {i}.md");
        write_text(base.clone(), path, link(i, "Target"), None).unwrap();
    }
    crate::modules::history::commands::make_version(base.clone(), Some("Start".into())).unwrap();

    let mut landed: BTreeMap<String, usize> = BTreeMap::new();
    let mut broken_after = Vec::new();
    for kill in 0..KILLS {
        let mut child = spawn_child("crash_child", &root, "");
        let lines = lines_of(&mut child);
        // From its first op on, so the delay falls in the ops and not in the process's start
        let mut last = String::new();
        while !OPS.contains(&last.as_str()) {
            last = lines.recv_timeout(Duration::from_secs(30)).unwrap();
        }
        // Spread over the time of a few ops: a write's is a few ms, a rename's of 200 links some tens
        std::thread::sleep(Duration::from_micros((kill as u64 * 7_919) % 250_000));
        child.kill().unwrap();
        child.wait().unwrap();
        while let Ok(line) = lines.recv_timeout(Duration::from_millis(200)) {
            if OPS.contains(&line.as_str()) {
                last = line;
            }
        }
        *landed.entry(last.clone()).or_default() += 1;

        // Opened again as the app opens it, which removes the hidden files of writes that ended in the crash
        crate::modules::workspace::open(base.clone(), WorkspaceStart::Bare).unwrap();
        let broken = check_whole(&root);
        if broken > 0 {
            broken_after.push(format!(
                "kill {kill} in {last}: {broken} links name no page"
            ));
        }
        check_index(&root);
        // The lock is free and the next save works, merging with what the crash left
        let start = Instant::now();
        let now = fs::read_to_string(root.join("Big.md")).unwrap();
        let op = Op::Write {
            path: "Big.md".into(),
            text: big(version_of(&now) + 1),
            base: Base::Text(now),
            merge: Merge::KeepNew,
        };
        assert_eq!(
            apply_one(&root, &Author::You, op).unwrap(),
            Done::Wrote(Wrote::Written)
        );
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "{:?}",
            start.elapsed()
        );
        // The rename is finished by hand where the crash left it halfway, as the person would fix the links
        if broken > 0 {
            let (name, _) = target_names(&root);
            for i in 0..LINKS {
                let path = format!("Links/Link {i}.md");
                crate::modules::testing::write_text(base.clone(), path, link(i, name)).unwrap();
            }
        }
    }
    eprintln!("kills landed in: {landed:?}");
    eprintln!(
        "renames left halfway: {} of {KILLS}\n{}",
        broken_after.len(),
        broken_after.join("\n")
    );
    // What the crashes wrote without recording it shows as changed outside Kioku, never lost
    eprintln!("credits of Big.md: {:?}", credits_of(&base, "Big.md"));
    assert!(
        landed.len() >= 2,
        "the kills fell in one kind of op: {landed:?}"
    );
}

/// Checks every file the child writes is whole and no write's hidden file is left, answering how many links name
/// a page that isn't there, as a rename the crash stopped between its move and its links leaves them
fn check_whole(root: &Path) -> usize {
    let big_text = fs::read_to_string(root.join("Big.md")).unwrap();
    assert_eq!(big_text, big(version_of(&big_text)), "Big.md is cut off");
    let agent_text = fs::read_to_string(root.join("Agent.md")).unwrap();
    assert_eq!(
        agent_text,
        small(version_of(&agent_text)),
        "Agent.md is cut off"
    );
    let (name, other) = target_names(root);
    assert!(
        !root.join(format!("{other}.md")).exists(),
        "both names are there"
    );
    assert_eq!(
        fs::read_to_string(root.join(format!("{name}.md"))).unwrap(),
        TARGET_TEXT
    );
    let mut broken = 0;
    for i in 0..LINKS {
        let text = fs::read_to_string(root.join(format!("Links/Link {i}.md"))).unwrap();
        if text == link(i, other) {
            broken += 1;
        } else {
            assert_eq!(text, link(i, name), "Link {i} is cut off");
        }
    }
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).unwrap().flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if entry.file_type().unwrap().is_dir() && name != ".git" {
                folders.push(entry.path());
            }
            assert!(
                !name.starts_with(crate::environment::git::WRITING_PREFIX),
                "a write's hidden file is left: {}",
                entry.path().display()
            );
        }
    }
    let local = workspace::local_dir(root).unwrap();
    for entry in fs::read_dir(&local).unwrap().flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        assert!(
            !name.contains("-unreadable-"),
            "a record was damaged: {name}"
        );
    }
    return broken;
}

/// Checks the index lists the pages on disk and finds the text each holds now
fn check_index(root: &Path) {
    let indexed: Vec<String> = index::read(root, Scope::All, |conn| {
        let mut statement = conn
            .prepare("SELECT path FROM pages ORDER BY path")
            .map_err(index::sql)?;
        let paths = statement
            .query_map([], |row| row.get(0))
            .map_err(index::sql)?
            .collect::<Result<Vec<String>, _>>()
            .map_err(index::sql)?;
        return Ok(paths);
    })
    .unwrap();
    let (name, _) = target_names(root);
    let mut on_disk: Vec<String> = [
        "Big.md".to_string(),
        "Agent.md".into(),
        format!("{name}.md"),
    ]
    .into_iter()
    .chain((0..LINKS).map(|i| format!("Links/Link {i}.md")))
    .collect();
    on_disk.sort();
    let pages: Vec<&String> = indexed.iter().filter(|p| p.ends_with(".md")).collect();
    let expected: Vec<&String> = on_disk.iter().collect();
    assert_eq!(pages.len(), expected.len(), "{pages:?}");
    assert!(expected.iter().all(|p| pages.contains(p)), "{pages:?}");
    let found = |text: &str| {
        return index::read(root, Scope::All, |conn| index::search(conn, text, 5))
            .unwrap()
            .into_iter()
            .map(|hit| hit.path)
            .collect::<Vec<_>>();
    };
    let big_text = fs::read_to_string(root.join("Big.md")).unwrap();
    assert_eq!(
        found(&format!("v{}bigmark", version_of(&big_text))),
        ["Big.md"]
    );
    let agent_text = fs::read_to_string(root.join("Agent.md")).unwrap();
    assert_eq!(
        found(&format!("v{}agentmark", version_of(&agent_text))),
        ["Agent.md"]
    );
}

// Two writers on one page

const WRITES: usize = 20;

/// A page each writer adds its lines to in a part of its own, and whose `Mood:` line both set. Unchanged lines
/// between the parts, so edits of different parts merge.
const SHARED: &str =
    "# Shared\n\nwindow end\n\nOne\nTwo\nThree\n\nMood: none\n\nFour\nFive\nSix\n\nagent end\n";

/// What one write of a writer answered
#[derive(Debug, Clone, PartialEq)]
enum Outcome {
    Wrote(Wrote),
    Refused(ErrorKind),
}

/// Whether a writer's write `n` also sets `Mood:`, the line both writers change, so some writes overlap and the rest
/// merge
fn sets_mood(n: usize) -> bool {
    return n.is_multiple_of(3);
}

/// The writes of one writer on Shared.md, each from the text it read: the window's saves of typing, which take the
/// lines both changed, or an agent's `edit_page` from the base it read, refused where they overlap. Each adds its
/// line `<role> <n>`, and some set `Mood: <role> <n>`.
fn writes(root: &Path, role: &str) -> Vec<Outcome> {
    let base = root.to_string_lossy().to_string();
    let session = agent("two writers");
    return (0..WRITES)
        .map(|n| {
            let edit = |text: &str| {
                let added = text.replace(
                    &format!("{role} end\n"),
                    &format!("{role} {n}\n{role} end\n"),
                );
                if !sets_mood(n) {
                    return added;
                }
                let mood = text.lines().find(|l| l.starts_with("Mood: ")).unwrap();
                return added.replace(mood, &format!("Mood: {role} {n}"));
            };
            let answer = if role == "window" {
                let read = fs::read_to_string(root.join("Shared.md")).unwrap();
                // The typing's pause before its save
                std::thread::sleep(Duration::from_millis(n as u64 % 5 * 4));
                save_page(base.clone(), "Shared.md".into(), edit(&read), Some(read))
            } else {
                let args = ReadPageArgs {
                    path: "Shared.md".into(),
                };
                let page: serde_json::Value =
                    serde_json::from_str(&tools::read_page(root, args).unwrap()).unwrap();
                std::thread::sleep(Duration::from_millis(n as u64 % 3 * 5));
                let args = EditPageArgs {
                    path: "Shared.md".into(),
                    base_id: page["base_id"].as_str().unwrap().into(),
                    edits: None,
                    text: Some(edit(page["text"].as_str().unwrap())),
                    allow_removing: None,
                    properties: None,
                    reason: "Adds a line".into(),
                    summary: None,
                };
                // `kioku mcp` answers the agent in words; the kind is the window's
                tools::edit_page(root, &session, args)
                    .map_err(|message| {
                        let kind = if message.contains("changed since") {
                            ErrorKind::ChangedSinceRead
                        } else {
                            panic!("{message}")
                        };
                        return crate::common::KiokuError::new(kind, message);
                    })
                    .map(|_| Wrote::Written)
            };
            return match answer {
                Ok(wrote) => Outcome::Wrote(wrote),
                Err(error) => Outcome::Refused(error.kind),
            };
        })
        .collect();
}

/// Checks that each write the writers were told went through is in the page and none refused is, that the window's
/// typing is never refused, and that `Mood:` is a value a write that went through set
fn check_writes(root: &Path, outcomes: &[(&str, Vec<Outcome>)]) {
    let text = fs::read_to_string(root.join("Shared.md")).unwrap();
    let mut moods = vec!["Mood: none".to_string()];
    for (role, outcomes) in outcomes {
        for (n, outcome) in outcomes.iter().enumerate() {
            let line = format!("\n{role} {n}\n");
            match outcome {
                Outcome::Wrote(_) => {
                    assert!(
                        text.contains(&line),
                        "{role} {n} went through and is gone:\n{text}"
                    );
                    if sets_mood(n) {
                        moods.push(format!("Mood: {role} {n}"));
                    }
                }
                Outcome::Refused(kind) => {
                    assert_eq!(*role, "agent", "the window's typing was refused");
                    assert_eq!(*kind, ErrorKind::ChangedSinceRead);
                    assert!(!text.contains(&line), "{role} {n} was refused and is there");
                }
            }
        }
    }
    let mood = text.lines().find(|l| l.starts_with("Mood: ")).unwrap();
    assert!(moods.iter().any(|m| m == mood), "{mood} was never written");
    assert_eq!(text.matches("Mood: ").count(), 1, "{text}");
    // Both writers' changes are recorded, so none shows as an outside change, and the agent's is credited
    let credits = credits_of(&root.to_string_lossy(), "Shared.md").unwrap();
    assert!(!credits.iter().any(|c| c == "Outside Kioku"), "{credits:?}");
    let agent_wrote = outcomes
        .iter()
        .any(|(role, o)| *role == "agent" && o.iter().any(|o| matches!(o, Outcome::Wrote(_))));
    assert_eq!(
        credits.iter().any(|c| c == "Claude Code"),
        agent_wrote,
        "{credits:?}"
    );
}

fn tally(outcomes: &[Outcome]) -> BTreeMap<String, usize> {
    let mut counts = BTreeMap::new();
    for outcome in outcomes {
        *counts.entry(format!("{outcome:?}")).or_default() += 1;
    }
    return counts;
}

fn shared_workspace() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("Workspace");
    fs::create_dir(&root).unwrap();
    let root = root.canonicalize().unwrap();
    opened(&root);
    let base = root.to_string_lossy().to_string();
    write_text(base.clone(), "Shared.md".into(), SHARED.into(), None).unwrap();
    crate::modules::history::commands::make_version(base, Some("Start".into())).unwrap();
    return (dir, root);
}

#[test]
fn the_window_and_an_agent_on_one_page_lose_nothing() {
    let (_dir, root) = shared_workspace();
    let threads: Vec<_> = ["window", "agent"]
        .into_iter()
        .map(|role| {
            let root = root.clone();
            return std::thread::spawn(move || (role, writes(&root, role)));
        })
        .collect();
    let outcomes: Vec<_> = threads.into_iter().map(|t| t.join().unwrap()).collect();
    for (role, outcomes) in &outcomes {
        eprintln!("{role}: {:?}", tally(outcomes));
    }
    check_writes(&root, &outcomes);
}

/// A writer of `the_window_and_an_agent_in_two_processes_lose_nothing`, printing each outcome
#[test]
#[ignore = "the child process of the_window_and_an_agent_in_two_processes_lose_nothing"]
fn writer_child() {
    let Some(root) = child_root() else {
        return;
    };
    let role = std::env::var(ROLE).unwrap();
    // As the app's window opens it, so its commands take it
    opened(&root);
    for outcome in writes(&root, &role) {
        println!("outcome {outcome:?}");
    }
    println!("done");
}

/// As the app and `kioku mcp` run: two processes, which share only the files, the lock and the records
#[test]
fn the_window_and_an_agent_in_two_processes_lose_nothing() {
    let (_dir, root) = shared_workspace();
    let mut children: Vec<_> = ["window", "agent"]
        .into_iter()
        .map(|role| (role, spawn_child("writer_child", &root, role)))
        .collect();
    let mut outcomes = Vec::new();
    for (role, child) in &mut children {
        let lines = lines_of(child);
        let mut mine = Vec::new();
        loop {
            let line = lines.recv_timeout(Duration::from_secs(60)).unwrap();
            if line == "done" {
                break;
            }
            let Some(outcome) = line.strip_prefix("outcome ") else {
                continue;
            };
            mine.push(match outcome {
                "Wrote(Written)" => Outcome::Wrote(Wrote::Written),
                "Wrote(Merged)" => Outcome::Wrote(Wrote::Merged),
                "Wrote(Replaced)" => Outcome::Wrote(Wrote::Replaced),
                "Wrote(Unchanged)" => Outcome::Wrote(Wrote::Unchanged),
                "Refused(ChangedSinceRead)" => Outcome::Refused(ErrorKind::ChangedSinceRead),
                other => panic!("{role}: {other}"),
            });
        }
        assert!(child.wait().unwrap().success());
        eprintln!("{role}: {:?}", tally(&mine));
        outcomes.push((*role, mine));
    }
    check_writes(&root, &outcomes);
}
