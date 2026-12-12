//! Two devices syncing through a bare repository in a temporary folder

use crate::environment::git::run_ok;
use crate::modules::history::commands::make_version;
use crate::modules::sync::commands::{
    connect_backup, resolve_conflicts, stop_connecting, sync, sync_conflicts, ConflictChoice,
    ConflictKeep, Resolved,
};
use crate::modules::sync::remote::{remote_url, SyncResult, NEWER};
use crate::modules::testing::write_text;
use std::fs;
use std::path::{Path, PathBuf};

struct Devices {
    _dir: tempfile::TempDir,
    remote: PathBuf,
    here: String,
    there: String,
}

/// This Mac with `Note.md` and `Plan.md` backed up, and another device that joined the backup
fn two_devices() -> Devices {
    let dir = tempfile::tempdir().unwrap();
    let remote = dir.path().join("backup.git");
    let remote_arg = remote.to_string_lossy().to_string();
    run_ok(
        dir.path(),
        &["init", "-q", "--bare", "-b", "main", &remote_arg],
    )
    .unwrap();
    let mut roots = Vec::new();
    for name in ["here", "there"] {
        let root = dir.path().join(name);
        fs::create_dir(&root).unwrap();
        crate::modules::testing::opened(&root);
        roots.push(root.to_string_lossy().to_string());
    }
    let (here, there) = (roots[0].clone(), roots[1].clone());
    write_text(here.clone(), "Note.md".into(), "one\n".into()).unwrap();
    write_text(
        here.clone(),
        "Plan.md".into(),
        "# Plan\n\nFirst\n\nSecond\n".into(),
    )
    .unwrap();
    make_version(here.clone(), Some("Start".into())).unwrap();
    assert_eq!(
        connect_backup(here.clone(), remote_arg.clone()).unwrap(),
        synced(false)
    );
    assert_eq!(
        connect_backup(there.clone(), remote_arg).unwrap(),
        synced(true)
    );
    return Devices {
        _dir: dir,
        remote,
        here,
        there,
    };
}

fn synced(pulled: bool) -> SyncResult {
    return SyncResult::Synced { pulled };
}

fn save(root: &str, path: &str, text: &str) {
    write_text(root.to_string(), path.to_string(), text.to_string()).unwrap();
    make_version(root.to_string(), None).unwrap();
}

fn read(root: &str, path: &str) -> String {
    return fs::read_to_string(Path::new(root).join(path)).unwrap();
}

fn parents(root: &str) -> usize {
    let line = run_ok(Path::new(root), &["log", "-1", "--format=%P"]).unwrap();
    return line.split_whitespace().count();
}

#[test]
fn a_version_saved_on_one_device_arrives_on_the_other() {
    let d = two_devices();
    save(&d.here, "Note.md", "two\n");
    assert_eq!(sync(d.here.clone()).unwrap(), synced(false));

    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));

    assert_eq!(read(&d.there, "Note.md"), "two\n");
}

#[test]
fn a_sync_stops_at_a_workspace_a_newer_kioku_saved() {
    let d = two_devices();
    save(&d.there, "Note.md", "two\n");
    // As a newer Kioku upgrades it there, and syncs
    let there = Path::new(&d.there);
    fs::write(there.join("kioku.yaml"), "format: 2\n").unwrap();
    crate::modules::history::git::commit(there, &["kioku.yaml".into()], "Update").unwrap();
    run_ok(there, &["push", "-q", "origin", "main"]).unwrap();
    let stopped = SyncResult::Failed {
        message: NEWER.to_string(),
    };

    assert_eq!(sync(d.here.clone()).unwrap(), stopped);
    assert_eq!(read(&d.here, "Note.md"), "one\n");

    // Nor with a version of its own to bring together with the other's
    save(&d.here, "Plan.md", "Third\n");
    assert_eq!(sync(d.here.clone()).unwrap(), stopped);
    assert_eq!(read(&d.here, "Note.md"), "one\n");

    // Nor from the upgraded one, back on a Kioku that doesn't know its version
    assert_eq!(sync(d.there.clone()).unwrap(), stopped);
}

#[test]
fn changes_to_different_pages_merge_into_a_version_with_both_sides() {
    let d = two_devices();
    save(&d.there, "Note.md", "from there\n");
    sync(d.there.clone()).unwrap();
    save(&d.here, "Plan.md", "# Plan\n\nFirst, here\n\nSecond\n");

    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));

    assert_eq!(read(&d.here, "Note.md"), "from there\n");
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
    assert_eq!(parents(&d.here), 2);
    // And the other device gets the merge as it is
    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));
    assert_eq!(
        read(&d.there, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
}

#[test]
fn subpages_ordered_on_both_devices_merge_without_asking() {
    // A page is a page in any case of `.md`
    for name in ["Trips.md", "Ideas.MD"] {
        let d = two_devices();
        let page =
            |order: &str, body: &str| format!("---\norder: [{order}]\n---\n# Trips\n\n{body}\n");
        save(&d.here, name, &page("Lisbon, Porto", "Plans"));
        sync(d.here.clone()).unwrap();
        sync(d.there.clone()).unwrap();
        save(&d.there, name, &page("Lisbon, Porto, Madeira", "Plans"));
        sync(d.there.clone()).unwrap();
        save(&d.here, name, &page("Porto, Lisbon", "Plans for May"));

        assert_eq!(sync(d.here.clone()).unwrap(), synced(true), "{name}");

        assert_eq!(
            read(&d.here, name),
            page("Porto, Lisbon, Madeira", "Plans for May")
        );
    }
}

#[test]
fn views_added_to_a_database_on_both_devices_merge_without_asking() {
    let d = two_devices();
    let schema = "properties:\n  - name: Status\n    type: select\n\nviews:\n  - name: All\n";
    save(&d.here, "Books/database.yaml", schema);
    sync(d.here.clone()).unwrap();
    sync(d.there.clone()).unwrap();
    save(
        &d.there,
        "Books/database.yaml",
        &format!("{schema}  - name: Board\n    layout: board\n"),
    );
    sync(d.there.clone()).unwrap();
    save(
        &d.here,
        "Books/database.yaml",
        &format!("{schema}  - name: Finished\n"),
    );

    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));

    assert_eq!(
        read(&d.here, "Books/database.yaml"),
        format!("{schema}  - name: Finished\n  - name: Board\n    layout: board\n")
    );
}

#[test]
fn rows_dragged_in_one_view_on_both_devices_keep_both_drops_and_never_repeat() {
    let schema = |order: &[&str]| {
        let names: String = order.iter().map(|n| format!("      - {n}\n")).collect();
        format!("properties:\n  - name: Status\n    type: select\n\nviews:\n  - name: All\n    order:\n{names}")
    };
    let base = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    // Near each other, which git's line merge can't take apart: both drops stay
    let d = two_devices();
    save(&d.here, "Books/database.yaml", &schema(&base));
    sync(d.here.clone()).unwrap();
    sync(d.there.clone()).unwrap();
    save(
        &d.there,
        "Books/database.yaml",
        &schema(&["a", "c", "b", "d", "e", "f", "g", "h", "i", "j"]),
    );
    sync(d.there.clone()).unwrap();
    save(
        &d.here,
        "Books/database.yaml",
        &schema(&["a", "e", "b", "c", "d", "f", "g", "h", "i", "j"]),
    );
    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));
    // There c went above b, here e below a
    assert_eq!(
        read(&d.here, "Books/database.yaml"),
        schema(&["a", "e", "c", "b", "d", "f", "g", "h", "i", "j"])
    );

    // The same row dragged to far-apart places, which git merges cleanly into a list naming it twice: it lands once,
    // where this device put it
    let d = two_devices();
    save(&d.here, "Books/database.yaml", &schema(&base));
    sync(d.here.clone()).unwrap();
    sync(d.there.clone()).unwrap();
    save(
        &d.there,
        "Books/database.yaml",
        &schema(&["a", "b", "c", "d", "f", "g", "h", "i", "j", "e"]),
    );
    sync(d.there.clone()).unwrap();
    save(
        &d.here,
        "Books/database.yaml",
        &schema(&["e", "a", "b", "c", "d", "f", "g", "h", "i", "j"]),
    );
    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));
    assert_eq!(
        read(&d.here, "Books/database.yaml"),
        schema(&["e", "a", "b", "c", "d", "f", "g", "h", "i", "j"])
    );
}

/// The same line of Plan.md changed on both devices, as a conflict on this Mac
fn conflicting_plan() -> Devices {
    let d = two_devices();
    save(&d.there, "Plan.md", "# Plan\n\nFirst, there\n\nSecond\n");
    sync(d.there.clone()).unwrap();
    save(&d.here, "Plan.md", "# Plan\n\nFirst, here\n\nSecond\n");
    assert_eq!(
        sync(d.here.clone()).unwrap(),
        SyncResult::Conflict { files: 1 }
    );
    return d;
}

fn resolve(d: &Devices, keep: ConflictKeep) -> SyncResult {
    return resolve_with_copies(d, keep).result;
}

fn resolve_with_copies(d: &Devices, keep: ConflictKeep) -> Resolved {
    let conflicts = sync_conflicts(d.here.clone()).unwrap().unwrap();
    assert_eq!(conflicts.files.len(), 1);
    assert_eq!(conflicts.files[0].path, "Plan.md");
    let choice = ConflictChoice {
        path: "Plan.md".into(),
        keep,
    };
    return resolve_conflicts(
        d.here.clone(),
        conflicts.ours,
        conflicts.theirs,
        vec![choice],
    )
    .unwrap();
}

#[test]
fn a_conflict_leaves_the_files_as_they_were_until_resolved() {
    let d = conflicting_plan();
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
    assert_eq!(parents(&d.here), 1);
}

#[test]
fn a_conflict_resolved_with_this_device_keeps_this_text_and_records_both() {
    let d = conflicting_plan();
    assert_eq!(resolve(&d, ConflictKeep::Here), synced(true));
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
    assert_eq!(parents(&d.here), 2);
    assert!(sync_conflicts(d.here.clone()).unwrap().is_none());
    // The other device takes the resolution without a conflict of its own
    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));
    assert_eq!(
        read(&d.there, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
}

#[test]
fn a_conflict_resolved_with_the_other_device_takes_its_text() {
    let d = conflicting_plan();
    assert_eq!(resolve(&d, ConflictKeep::There), synced(true));
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, there\n\nSecond\n"
    );
}

#[test]
fn a_conflict_resolved_with_both_keeps_the_other_as_a_copy() {
    let d = conflicting_plan();
    let resolved = resolve_with_copies(&d, ConflictKeep::Both);
    assert_eq!(resolved.result, synced(true));
    assert_eq!(resolved.copies, vec!["Plan-other-device.md".to_string()]);
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
    // Titled apart from the page it copies, its heading moved into `title:`
    assert_eq!(
        read(&d.here, "Plan-other-device.md"),
        "---\ntitle: Plan (other device)\n---\nFirst, there\n\nSecond\n"
    );
}

#[test]
fn a_conflict_resolved_by_editing_takes_the_written_text() {
    let d = conflicting_plan();
    let text = "# Plan\n\nFirst, here and there\n\nSecond\n".to_string();
    assert_eq!(
        resolve(&d, ConflictKeep::Edited { text: text.clone() }),
        synced(true)
    );
    assert_eq!(read(&d.here, "Plan.md"), text);
}

#[test]
fn a_resolution_is_refused_after_a_version_saved_meanwhile() {
    let d = conflicting_plan();
    let conflicts = sync_conflicts(d.here.clone()).unwrap().unwrap();
    save(&d.here, "Note.md", "meanwhile\n");
    let choice = ConflictChoice {
        path: "Plan.md".into(),
        keep: ConflictKeep::Here,
    };

    let refused = resolve_conflicts(
        d.here.clone(),
        conflicts.ours,
        conflicts.theirs,
        vec![choice],
    );

    assert!(refused.is_err());
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, here\n\nSecond\n"
    );
}

#[test]
fn unsaved_edits_wait_when_the_other_device_changed_the_same_page() {
    let d = two_devices();
    save(&d.there, "Note.md", "from there\n");
    sync(d.there.clone()).unwrap();
    write_text(d.here.clone(), "Note.md".into(), "unsaved here\n".into()).unwrap();
    write_text(
        d.here.clone(),
        "Plan.md".into(),
        "# Plan\n\nunsaved too\n".into(),
    )
    .unwrap();

    let result = sync(d.here.clone()).unwrap();

    assert_eq!(
        result,
        SyncResult::Unsaved {
            paths: vec!["Note.md".into()]
        }
    );
    assert_eq!(read(&d.here, "Note.md"), "unsaved here\n");
    // Saving a version lets the next sync merge them
    make_version(d.here.clone(), None).unwrap();
    assert_eq!(
        sync(d.here.clone()).unwrap(),
        SyncResult::Conflict { files: 1 }
    );
}

#[test]
fn an_outside_change_waits_only_for_a_version_like_the_persons_edits() {
    let d = two_devices();
    save(&d.there, "Plan.md", "# Plan\n\nFirst\n\nSecond, there\n");
    sync(d.there.clone()).unwrap();
    fs::write(
        Path::new(&d.here).join("Plan.md"),
        "# Plan\n\nFirst, from another app\n\nSecond\n",
    )
    .unwrap();

    // Credited to Outside Kioku, so the version saved before the next sync holds it
    assert_eq!(
        sync(d.here.clone()).unwrap(),
        SyncResult::Unsaved {
            paths: vec!["Plan.md".into()]
        }
    );
    assert_eq!(
        crate::modules::testing::credits_of(&d.here, "Plan.md"),
        crate::modules::testing::outside_only()
    );
    make_version(d.here.clone(), None).unwrap();
    let body = run_ok(Path::new(&d.here), &["log", "-1", "--format=%B"]).unwrap();
    assert!(body.contains("Kioku-Outside: Plan.md"), "{body}");

    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));
    assert_eq!(
        read(&d.here, "Plan.md"),
        "# Plan\n\nFirst, from another app\n\nSecond, there\n"
    );
}

#[test]
fn unsaved_edits_to_other_pages_stay_through_a_pull() {
    let d = two_devices();
    save(&d.there, "Note.md", "from there\n");
    sync(d.there.clone()).unwrap();
    write_text(
        d.here.clone(),
        "Plan.md".into(),
        "# Plan\n\nunsaved\n".into(),
    )
    .unwrap();

    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));

    assert_eq!(read(&d.here, "Note.md"), "from there\n");
    assert_eq!(read(&d.here, "Plan.md"), "# Plan\n\nunsaved\n");
}

#[test]
fn an_unreachable_remote_is_offline_and_versions_wait_for_the_next_sync() {
    let d = two_devices();
    let remote = d.remote.to_string_lossy().to_string();
    let here = Path::new(&d.here);
    run_ok(
        here,
        &[
            "remote",
            "set-url",
            "origin",
            "http://127.0.0.1:9/backup.git",
        ],
    )
    .unwrap();
    save(&d.here, "Note.md", "offline\n");

    assert!(matches!(
        sync(d.here.clone()).unwrap(),
        SyncResult::Offline { .. }
    ));

    run_ok(here, &["remote", "set-url", "origin", &remote]).unwrap();
    assert_eq!(sync(d.here.clone()).unwrap(), synced(false));
    sync(d.there.clone()).unwrap();
    assert_eq!(read(&d.there, "Note.md"), "offline\n");
}

#[test]
fn connecting_refuses_a_repository_that_holds_something_else() {
    let d = two_devices();
    let dir = tempfile::tempdir().unwrap();
    let other = dir.path().to_string_lossy().to_string();
    crate::modules::testing::opened(dir.path());
    save(&other, "Else.md", "else\n");

    let refused = connect_backup(other, d.remote.to_string_lossy().to_string());

    assert!(refused
        .unwrap_err()
        .message
        .contains("holds something else"));
}

#[test]
fn a_backup_too_large_for_one_upload_goes_up_in_parts() {
    // A remote that, like GitHub's limit per upload, turns down an upload over 600 KB
    let d = two_devices();
    let hook = d.remote.join("hooks/pre-receive");
    fs::write(
        &hook,
        "#!/bin/sh\nsize=$(du -sk \"$GIT_QUARANTINE_PATH\" | cut -f1)\nif [ \"$size\" -gt 600 ]; then echo \"fatal: pack exceeds maximum allowed size\" >&2; exit 1; fi\n",
    )
    .unwrap();
    fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let media = Path::new(&d.here).join("Trips/Lisbon");
    fs::create_dir_all(&media).unwrap();
    // Noise, which doesn't compress, like photos
    let mut state: u64 = 0x9e37_79b9_7f4a_7c15;
    for n in 0..4 {
        let bytes: Vec<u8> = (0..300_000)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                return (state >> 24) as u8;
            })
            .collect();
        fs::write(media.join(format!("photo {n}.jpg")), bytes).unwrap();
    }
    let photos: Vec<String> = (0..4)
        .map(|n| format!("Trips/Lisbon/photo {n}.jpg"))
        .collect();
    crate::modules::history::git::commit(Path::new(&d.here), &photos, "Add photos").unwrap();
    assert!(matches!(
        sync(d.here.clone()).unwrap(),
        SyncResult::Failed { .. }
    ));

    std::env::set_var("KIOKU_UPLOAD_PART_BYTES", "400000");
    let result = sync(d.here.clone());
    std::env::remove_var("KIOKU_UPLOAD_PART_BYTES");

    assert_eq!(result.unwrap(), synced(false));
    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));
    assert!(Path::new(&d.there)
        .join("Trips/Lisbon/photo 3.jpg")
        .exists());
    let branches = run_ok(&d.remote, &["branch", "--list"]).unwrap();
    assert!(!branches.contains("kioku-upload"), "{branches}");
}

/// A workspace of `count` small pages in one version, and an empty bare repository beside it
fn big_workspace(count: usize) -> (tempfile::TempDir, String, String) {
    let dir = tempfile::tempdir().unwrap();
    let remote = dir.path().join("backup.git");
    let remote_arg = remote.to_string_lossy().to_string();
    run_ok(
        dir.path(),
        &["init", "-q", "--bare", "-b", "main", &remote_arg],
    )
    .unwrap();
    let root = dir.path().join("Notes");
    fs::create_dir_all(root.join("Daily")).unwrap();
    crate::modules::testing::opened(&root);
    let paths: Vec<String> = (0..count)
        .map(|n| {
            let path = format!("Daily/Page {n}.md");
            fs::write(root.join(&path), format!("Page {n}\n")).unwrap();
            return path;
        })
        .collect();
    crate::modules::history::git::commit(&root, &paths, "Import").unwrap();
    return (dir, root.to_string_lossy().to_string(), remote_arg);
}

/// Runs `call` on a thread, failing the test when it hasn't ended within `seconds`
fn within<T: Send + 'static>(seconds: u64, call: impl FnOnce() -> T + Send + 'static) -> T {
    let (send, receive) = std::sync::mpsc::channel();
    std::thread::spawn(move || send.send(call()));
    return receive
        .recv_timeout(std::time::Duration::from_secs(seconds))
        .unwrap_or_else(|_| panic!("didn't end within {seconds} seconds"));
}

/// Guards a first upload that never ended. It takes about twenty seconds, so it runs in `check:release`, `cargo test
/// --release -p kioku ten_thousand_files -- --ignored`.
#[test]
#[ignore]
fn the_first_backup_of_a_workspace_with_ten_thousand_files_finishes() {
    let (_dir, root, remote) = big_workspace(10_000);

    let connect_root = root.clone();
    let result = within(180, move || connect_backup(connect_root, remote));

    assert_eq!(result.unwrap(), synced(false));
    let pushed = run_ok(Path::new(&root), &["rev-parse", "origin/main"]).unwrap();
    let head = run_ok(Path::new(&root), &["rev-parse", "HEAD"]).unwrap();
    assert_eq!(pushed, head);
}

#[test]
fn a_connect_that_fails_or_is_stopped_keeps_no_remote() {
    let (_dir, root, remote) = big_workspace(10);
    // A remote that turns every upload down, then one that takes long to answer
    let hook = Path::new(&remote).join("hooks/pre-receive");
    fs::write(&hook, "#!/bin/sh\necho 'refusing everything' >&2\nexit 1\n").unwrap();
    fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();

    let refused = connect_backup(root.clone(), remote.clone()).unwrap_err();

    assert!(
        refused.message.contains("didn't take the backup"),
        "{}",
        refused.message
    );
    assert_eq!(remote_url(Path::new(&root)), None);

    let started = Path::new(&remote).join("upload-started");
    let slow = format!("#!/bin/sh\ntouch '{}'\nsleep 60\n", started.display());
    fs::write(&hook, slow).unwrap();
    let stopper = root.clone();
    std::thread::spawn(move || {
        // Stopped once the upload is under way, however long it took to start
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while !started.exists() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        stop_connecting(stopper).unwrap();
    });
    let connect_root = root.clone();
    let stopped = within(20, move || connect_backup(connect_root, remote)).unwrap_err();

    assert!(stopped.message.contains("Stopped"), "{}", stopped.message);
    assert_eq!(remote_url(Path::new(&root)), None);
}

#[test]
fn a_stop_that_comes_after_a_connect_leaves_the_next_sync_working() {
    let (dir, root, remote) = big_workspace(2);
    assert_eq!(connect_backup(root.clone(), remote).unwrap(), synced(false));
    // The same folder by another path
    let link = dir.path().join("Notes link");
    std::os::unix::fs::symlink(&root, &link).unwrap();
    stop_connecting(link.to_string_lossy().to_string()).unwrap();
    save(&root, "Daily/Page 0.md", "Edited\n");

    assert_eq!(sync(root.clone()).unwrap(), synced(false));
}

#[test]
fn a_pull_tells_what_it_brought_also_when_a_record_fails_to_prune() {
    let d = two_devices();
    save(&d.here, "Note.md", "two\n");
    sync(d.here.clone()).unwrap();
    let local = crate::environment::workspace::local_dir(Path::new(&d.there)).unwrap();
    fs::write(local.join("attribution.json"), "{ damaged").unwrap();

    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));

    assert_eq!(read(&d.there, "Note.md"), "two\n");
}

#[test]
fn a_pull_while_git_does_not_answer_keeps_the_versions_on_the_branch() {
    let d = two_devices();
    save(&d.there, "Plan.md", "# Plan\n\nThere\n");
    sync(d.there.clone()).unwrap();
    // A version here the backup doesn't have yet
    save(&d.here, "Note.md", "here\n");
    let here = Path::new(&d.here);
    let tip = run_ok(here, &["rev-parse", "HEAD"]).unwrap();
    let failing = crate::environment::git::faults::fail(&["rev-parse", "-q", "--verify", "HEAD"]);

    assert!(sync(d.here.clone()).is_err());

    drop(failing);
    assert_eq!(run_ok(here, &["rev-parse", "main"]).unwrap(), tip);
    assert_eq!(read(&d.here, "Note.md"), "here\n");
    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));
    assert_eq!(read(&d.here, "Plan.md"), "# Plan\n\nThere\n");
}

#[test]
fn deletions_of_pages_never_in_a_version_survive_syncs_versions_and_gc() {
    use crate::modules::changes::commands::{bring_back, changes};
    use crate::modules::pages::commands::remove_path;
    use crate::modules::testing::{agent, agent_write, Edit};
    use crate::modules::trash::commands::{delete_forever, restore_from_trash, trash_items};
    let d = two_devices();
    let here = Path::new(&d.here);
    let agents = "Today, with an agent's draft\r\n";
    let mine = "Made this morning ✓\n";
    write_text(d.here.clone(), "Today.md".into(), agents.into()).unwrap();
    write_text(d.here.clone(), "Morning.md".into(), mine.into()).unwrap();
    agent_write(here, &agent("s1"), "Today.md", Edit::Delete, "Tidy", None).unwrap();
    remove_path(d.here.clone(), "Morning.md".into()).unwrap();

    // A sync with nothing to pull, a version of another edit, and git's gc of what nothing reaches
    assert_eq!(sync(d.here.clone()).unwrap(), synced(false));
    save(&d.here, "Note.md", "two\n");
    assert_eq!(sync(d.here.clone()).unwrap(), synced(false));
    run_ok(here, &["gc", "--quiet", "--prune=now"]).unwrap();

    // The agent's still waits in Changes, credited, and both are in Trash
    let listed = changes(d.here.clone()).unwrap();
    let today = listed.iter().find(|c| c.change.path == "Today.md").unwrap();
    assert_eq!(today.agents.len(), 1);
    let trash: Vec<String> = trash_items(d.here.clone())
        .unwrap()
        .into_iter()
        .map(|item| item.path)
        .collect();
    assert_eq!(
        trash,
        vec!["Morning.md".to_string(), "Today.md".to_string()]
    );

    // Each comes back byte for byte, from the toast's Undo and from Trash
    assert_eq!(
        bring_back(d.here.clone(), vec!["Today.md".into()])
            .unwrap()
            .answer
            .files,
        vec!["Today.md".to_string()]
    );
    assert_eq!(read(&d.here, "Today.md"), agents);
    restore_from_trash(d.here.clone(), "Morning.md".into(), None).unwrap();
    assert_eq!(read(&d.here, "Morning.md"), mine);

    // Delete forever is the person's choice to let such a deletion go
    remove_path(d.here.clone(), "Morning.md".into()).unwrap();
    delete_forever(d.here.clone(), "Morning.md".into(), None).unwrap();
    make_version(d.here.clone(), None).unwrap();
    assert!(trash_items(d.here.clone()).unwrap().is_empty());
    assert!(bring_back(d.here.clone(), vec!["Morning.md".into()])
        .unwrap()
        .files
        .is_empty());
}

#[test]
fn a_merged_tree_keeps_an_executable_file_executable() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    crate::modules::testing::opened(root);
    fs::write(root.join("run.sh"), "echo one\n").unwrap();
    fs::set_permissions(root.join("run.sh"), fs::Permissions::from_mode(0o755)).unwrap();
    crate::modules::history::git::commit(root, &["run.sh".into()], "Start").unwrap();
    let blob = crate::environment::git::store_bytes_at(root, "run.sh", b"echo two\n").unwrap();

    let tree = crate::modules::sync::merge::tree_with_entries(
        root,
        "HEAD^{tree}",
        &[("run.sh".to_string(), Some(blob))],
    )
    .unwrap();

    let listed = run_ok(root, &["ls-tree", &tree]).unwrap();
    assert!(listed.starts_with("100755 blob"), "{listed}");
}

// MARK: - Renames

fn retitle(root: &str, path: &str, title: &str) {
    crate::modules::pages::commands::retitle_page(root.into(), path.into(), title.into(), None)
        .unwrap();
}

fn last_message(root: &str) -> String {
    return run_ok(Path::new(root), &["log", "-1", "--format=%B"]).unwrap();
}

#[test]
fn a_version_names_the_renames_kioku_made() {
    let d = two_devices();
    retitle(&d.here, "Plan.md", "Garden plan");
    make_version(d.here.clone(), None).unwrap();

    assert!(
        last_message(&d.here).contains("Kioku-Moved: Plan.md -> garden-plan.md"),
        "{}",
        last_message(&d.here)
    );
    // Only once: the next version names it no more
    save(&d.here, "Note.md", "two\n");
    assert!(!last_message(&d.here).contains("Kioku-Moved"));
}

#[test]
fn a_link_to_a_page_the_other_device_renamed_follows_it_in_the_merge() {
    let d = two_devices();
    retitle(&d.here, "Plan.md", "Garden plan");
    make_version(d.here.clone(), None).unwrap();
    sync(d.here.clone()).unwrap();
    save(&d.there, "Links.md", "See [[Plan#Second|the plan]].\n");

    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));

    assert_eq!(
        read(&d.there, "Links.md"),
        "See [[garden-plan#Second|the plan]].\n"
    );
    assert_eq!(parents(&d.there), 2);
    // The repair is in the merge, so the device that renamed gets it too
    assert_eq!(sync(d.here.clone()).unwrap(), synced(true));
    assert_eq!(
        read(&d.here, "Links.md"),
        "See [[garden-plan#Second|the plan]].\n"
    );
}

/// Two devices with a database of pillars, `Pillars/health.md` a row of it, and a database of goals relating to it
fn two_devices_with_pillars() -> Devices {
    let d = two_devices();
    for (path, text) in [
        ("Pillars/database.yaml", "title: Pillars\n"),
        ("Pillars/health.md", "---\ntitle: Health\n---\n"),
        (
            "Goals/database.yaml",
            "title: Goals\nproperties:\n  - name: Pillar\n    type: relation\n    database: Pillars\n",
        ),
    ] {
        write_text(d.here.clone(), path.into(), text.into()).unwrap();
    }
    make_version(d.here.clone(), Some("Pillars".into())).unwrap();
    sync(d.here.clone()).unwrap();
    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));
    return d;
}

/// The paths under `folder` on a device, from the workspace's folder
fn files_in(root: &str, folder: &str) -> Vec<String> {
    let mut found: Vec<String> = fs::read_dir(Path::new(root).join(folder))
        .unwrap()
        .map(|entry| format!("{folder}/{}", entry.unwrap().file_name().to_string_lossy()))
        .collect();
    found.sort();
    return found;
}

/// Syncs the other device, then this one, and the other again, so both have every version
fn sync_both(d: &Devices) -> (SyncResult, SyncResult) {
    sync(d.there.clone()).unwrap();
    let here = sync(d.here.clone()).unwrap();
    let there = sync(d.there.clone()).unwrap();
    return (here, there);
}

#[test]
fn a_link_and_a_relation_to_a_page_retitled_on_the_other_device_follow_it() {
    let d = two_devices_with_pillars();
    retitle(&d.here, "Pillars/health.md", "Wellbeing");
    make_version(d.here.clone(), None).unwrap();
    write_text(
        d.there.clone(),
        "Goals/squat.md".into(),
        "---\ntitle: Squat\nPillar:\n  - \"[[Pillars/health]]\"\n---\nFor [[Pillars/health#Strength|strength]].\n".into(),
    )
    .unwrap();
    make_version(d.there.clone(), None).unwrap();

    sync_both(&d);

    for root in [&d.here, &d.there] {
        assert_eq!(
            read(root, "Goals/squat.md"),
            "---\ntitle: Squat\nPillar:\n  - \"[[Pillars/wellbeing]]\"\n---\nFor [[Pillars/wellbeing#Strength|strength]].\n"
        );
        assert_eq!(
            files_in(root, "Pillars"),
            ["Pillars/database.yaml", "Pillars/wellbeing.md"]
        );
    }
}

#[test]
fn an_edit_not_in_a_version_follows_a_page_retitled_on_the_other_device_when_a_sync_only_catches_up(
) {
    let d = two_devices_with_pillars();
    retitle(&d.here, "Pillars/health.md", "Wellbeing");
    make_version(d.here.clone(), None).unwrap();
    sync(d.here.clone()).unwrap();
    // Written on the other device and in no version yet, so its sync only catches up
    write_text(
        d.there.clone(),
        "Goals/squat.md".into(),
        "---\ntitle: Squat\nPillar:\n  - \"[[Pillars/health]]\"\n---\nFor [[Pillars/health|health]].\n".into(),
    )
    .unwrap();

    assert_eq!(sync(d.there.clone()).unwrap(), synced(true));

    assert_eq!(parents(&d.there), 1);
    assert_eq!(
        read(&d.there, "Goals/squat.md"),
        "---\ntitle: Squat\nPillar:\n  - \"[[Pillars/wellbeing]]\"\n---\nFor [[Pillars/wellbeing|health]].\n"
    );
}

#[test]
fn a_row_retitled_on_one_device_and_edited_on_the_other_stays_one_row() {
    let d = two_devices_with_pillars();
    retitle(&d.here, "Pillars/health.md", "Wellbeing");
    make_version(d.here.clone(), None).unwrap();
    save(
        &d.there,
        "Pillars/health.md",
        "---\ntitle: Health\n---\nSleep eight hours.\n",
    );

    let (here, there) = sync_both(&d);

    assert_eq!((here, there), (synced(true), synced(true)));
    for root in [&d.here, &d.there] {
        assert_eq!(
            files_in(root, "Pillars"),
            ["Pillars/database.yaml", "Pillars/wellbeing.md"]
        );
        assert_eq!(
            read(root, "Pillars/wellbeing.md"),
            "---\ntitle: Wellbeing\n---\nSleep eight hours.\n"
        );
    }
}

#[test]
fn a_page_retitled_on_both_devices_is_one_conflict_on_one_page() {
    let d = two_devices_with_pillars();
    save(&d.there, "Notes.md", "See [[Pillars/health]].\n");
    retitle(&d.there, "Pillars/health.md", "Fitness");
    make_version(d.there.clone(), None).unwrap();
    sync(d.there.clone()).unwrap();
    retitle(&d.here, "Pillars/health.md", "Wellbeing");
    make_version(d.here.clone(), None).unwrap();

    assert_eq!(
        sync(d.here.clone()).unwrap(),
        SyncResult::Conflict { files: 1 }
    );
    let conflicts = sync_conflicts(d.here.clone()).unwrap().unwrap();
    let paths: Vec<&str> = conflicts.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["Pillars/wellbeing.md"]);

    // Keeping the other device's title keeps one row, and the links the other device rewrote name it
    let choice = ConflictChoice {
        path: "Pillars/wellbeing.md".into(),
        keep: ConflictKeep::There,
    };
    let resolved = resolve_conflicts(
        d.here.clone(),
        conflicts.ours,
        conflicts.theirs,
        vec![choice],
    );
    assert_eq!(resolved.unwrap().result, synced(true));
    assert_eq!(
        files_in(&d.here, "Pillars"),
        ["Pillars/database.yaml", "Pillars/wellbeing.md"]
    );
    assert!(read(&d.here, "Pillars/wellbeing.md").contains("title: Fitness"));
    assert_eq!(read(&d.here, "Notes.md"), "See [[Pillars/wellbeing]].\n");
}

#[test]
fn a_view_block_added_on_one_device_follows_a_database_retitled_on_the_other() {
    let d = two_devices_with_pillars();
    retitle(&d.here, "Pillars", "Areas");
    make_version(d.here.clone(), None).unwrap();
    save(
        &d.there,
        "Home.md",
        "```kioku.view\ndatabase: Pillars\n```\n\n[[Pillars/health]]\n",
    );

    sync_both(&d);

    for root in [&d.here, &d.there] {
        assert_eq!(
            read(root, "Home.md"),
            "```kioku.view\ndatabase: areas\n```\n\n[[areas/health]]\n"
        );
        assert!(read(root, "Goals/database.yaml").contains("database: areas"));
    }
}

#[test]
fn a_view_added_to_a_database_retitled_on_the_other_device_lands_in_its_new_folder() {
    let d = two_devices_with_pillars();
    retitle(&d.here, "Pillars", "Areas");
    make_version(d.here.clone(), None).unwrap();
    save(
        &d.there,
        "Pillars/database.yaml",
        "title: Pillars\nviews:\n  - name: Board\n    type: board\n",
    );

    let (here, there) = sync_both(&d);

    assert_eq!((here, there), (synced(true), synced(true)));
    for root in [&d.here, &d.there] {
        assert!(!Path::new(root).join("Pillars").exists());
        assert_eq!(
            read(root, "areas/database.yaml"),
            "title: Areas\nviews:\n  - name: Board\n    type: board\n"
        );
    }
}
