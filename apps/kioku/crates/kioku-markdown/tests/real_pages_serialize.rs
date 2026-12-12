//! A dry run of saving over a folder of real pages: every unedited page must come back byte for byte, a
//! one-character edit at the deepest line must change that line only on at least 99% of them, and a list moved out
//! of its item must read as moved. Prints the failures and timings. It runs over the playground workspace,
//! `tests/playground/workspace`, by default, and over a folder of real pages kept outside the repository with
//! `KIOKU_PAGES`:
//!
//! ```sh
//! KIOKU_PAGES=/path/to/workspace cargo test --release --test real_pages_serialize -- --nocapture
//! ```

mod support;

use std::fs;
use std::panic::{self, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use kioku_markdown::{check, parse, serialize, EditDocument};
use support::{
    changed_lines, edit_deepest, lift_children, meaning, opened, placed_match, untouched, written,
};

#[derive(Default)]
struct Tally {
    ok: usize,
    failures: Vec<String>,
}

impl Tally {
    fn record(&mut self, name: &str, result: Result<(), String>) {
        match result {
            Ok(()) => self.ok += 1,
            Err(error) => self.failures.push(format!("{name}: {error}")),
        }
    }

    fn print(&self, label: &str) {
        let total = self.ok + self.failures.len();
        println!(
            "{label}: {} of {total} ({:.2}%)",
            self.ok,
            100.0 * self.ok as f64 / total.max(1) as f64
        );
        for failure in self.failures.iter().take(25) {
            println!("  {failure}");
        }
        if self.failures.len() > 25 {
            println!("  … and {} more", self.failures.len() - 25);
        }
    }
}

#[test]
fn real_pages_save_byte_stable() {
    let root = std::env::var_os("KIOKU_PAGES").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/playground/workspace"),
        PathBuf::from,
    );
    let mut pages = Vec::new();
    collect(&root, &mut pages);
    pages.sort();
    assert!(!pages.is_empty(), "no pages under {}", root.display());

    let mut round_trip = [Tally::default(), Tally::default(), Tally::default()];
    let mut kept_line = Tally::default();
    let mut written_line = Tally::default();
    let mut lifted = Tally::default();
    let mut serialize_times = Vec::new();
    let mut check_times = Vec::new();
    let mut bytes = 0;
    let started = Instant::now();
    // Panics are counted as failures with their message, not printed as they happen
    panic::set_hook(Box::new(|_| {}));
    for page in &pages {
        let name = page
            .strip_prefix(&root)
            .unwrap_or(page)
            .display()
            .to_string();
        let Ok(text) = fs::read_to_string(page) else {
            continue;
        };
        bytes += text.len();
        let document = parse(&text);

        // Unedited, however much of the tree is written out
        let variants: [EditDocument; 3] =
            [untouched(&document), opened(&document), written(&document)];
        for (tally, edit) in round_trip.iter_mut().zip(&variants) {
            let result = guarded(|| {
                let output = serialize(edit, &text).map_err(|e| e.to_string())?;
                if output.text != text {
                    let line = first_difference(&text, &output.text);
                    return Err(format!("differs from line {line}"));
                }
                check(&text, &output.text, &output.changes).map_err(|e| e.to_string())?;
                placed_match(&output)
            });
            tally.record(&name, result);
        }

        // One character at the deepest line
        for (keep, tally) in [(true, &mut kept_line), (false, &mut written_line)] {
            let Some((edit, expected)) = edit_deepest(&document, keep) else {
                continue;
            };
            let result = guarded(|| {
                let start = Instant::now();
                let output = serialize(&edit, &text).map_err(|e| format!("serialize: {e}"))?;
                let serialized = start.elapsed();
                let start = Instant::now();
                check(&text, &output.text, &output.changes).map_err(|e| format!("guard: {e}"))?;
                if keep {
                    serialize_times.push((serialized, text.len(), page.clone()));
                    check_times.push(start.elapsed());
                }
                if meaning(&parse(&output.text)) != meaning(&expected) {
                    return Err("reads differently from the edit".into());
                }
                match changed_lines(&text, &output.text) {
                    Some(1) => {}
                    other => {
                        let line = first_difference(&text, &output.text);
                        return Err(format!("{other:?} lines changed, from line {line}"));
                    }
                }
                placed_match(&output)
            });
            tally.record(&name, result);
        }

        // A list moved out of its item, right after it
        if let Some((edit, expected)) = lift_children(&document) {
            let result = guarded(|| {
                let output = serialize(&edit, &text).map_err(|e| format!("serialize: {e}"))?;
                check(&text, &output.text, &output.changes).map_err(|e| format!("guard: {e}"))?;
                if meaning(&parse(&output.text)) != meaning(&expected) {
                    return Err("reads differently from the move".into());
                }
                placed_match(&output)
            });
            lifted.record(&name, result);
        }
    }
    let total = started.elapsed();

    println!("{} pages, {:.1} MB", pages.len(), bytes as f64 / 1e6);
    println!(
        "{} pages have a line of text to edit; the others have no paragraph or heading",
        kept_line.ok + kept_line.failures.len()
    );
    for (tally, label) in round_trip.iter().zip([
        "unedited, top-level blocks kept",
        "unedited, containers written, leaf blocks kept",
        "unedited, everything written",
    ]) {
        tally.print(label);
    }
    kept_line.print("deepest line edited, its other inline nodes kept: one line changed");
    written_line.print("deepest line edited, the whole line written: one line changed");
    lifted.print("a list moved out of its item: reads as moved");

    let mut sorted: Vec<Duration> = serialize_times.iter().map(|t| t.0).collect();
    sorted.sort();
    let mut checks = check_times.clone();
    checks.sort();
    let at = |v: &[Duration], q: f64| v[((v.len() - 1) as f64 * q).round() as usize];
    if !sorted.is_empty() {
        println!(
            "serialize one edit: total {:.0} ms, median {:.3} ms, p95 {:.3} ms, max {:.2} ms",
            ms(sorted.iter().sum()),
            ms(at(&sorted, 0.5)),
            ms(at(&sorted, 0.95)),
            ms(at(&sorted, 1.0))
        );
        println!(
            "write guard: total {:.0} ms, median {:.3} ms, p95 {:.3} ms, max {:.2} ms",
            ms(checks.iter().sum()),
            ms(at(&checks, 0.5)),
            ms(at(&checks, 0.95)),
            ms(at(&checks, 1.0))
        );
        serialize_times.sort_by_key(|t| std::cmp::Reverse(t.0));
        for (elapsed, size, page) in serialize_times.iter().take(3) {
            let name = page.strip_prefix(&root).unwrap_or(page).display();
            println!(
                "  slowest: {:.2} ms, {} KB, {name}",
                ms(*elapsed),
                size / 1000
            );
        }
    }
    println!("whole run {:.1} s", total.as_secs_f64());

    assert!(
        round_trip[0].failures.is_empty(),
        "{} unedited pages changed",
        round_trip[0].failures.len()
    );
    let rate = kept_line.ok as f64 / (kept_line.ok + kept_line.failures.len()).max(1) as f64;
    assert!(
        rate >= 0.99,
        "one-line edits stayed local on {:.2}% of pages",
        rate * 100.0
    );
}

fn guarded(f: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    panic::catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|payload| {
        let message = payload
            .downcast_ref::<String>()
            .cloned()
            .or_else(|| payload.downcast_ref::<&str>().map(|s| s.to_string()))
            .unwrap_or_default();
        Err(format!("panicked: {message}"))
    })
}

fn first_difference(a: &str, b: &str) -> usize {
    a.split('\n')
        .zip(b.split('\n'))
        .position(|(x, y)| x != y)
        .unwrap_or(a.split('\n').count().min(b.split('\n').count()))
        + 1
}

fn collect(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        if path.is_dir() {
            collect(&path, out);
        } else if path.extension().is_some_and(|ext| ext == "md") {
            out.push(path);
        }
    }
}

fn ms(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}
