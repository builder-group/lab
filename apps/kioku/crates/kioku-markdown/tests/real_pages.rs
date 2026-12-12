//! Parses every `.md` page under a folder of pages, checks the spans, and prints timings. It runs over the
//! playground workspace, `tests/playground/workspace`, by default, and over a folder of real pages kept outside the
//! repository with `KIOKU_PAGES`:
//!
//! ```sh
//! KIOKU_PAGES=/path/to/workspace cargo test --release --test real_pages -- --nocapture
//! ```

mod common;

use std::fs;
use std::panic;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use kioku_markdown::{extract, parse};

#[test]
fn real_pages_parse_with_valid_spans() {
    let root = std::env::var_os("KIOKU_PAGES").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/playground/workspace"),
        PathBuf::from,
    );
    let mut pages = Vec::new();
    collect(&root, &mut pages);
    pages.sort();
    assert!(!pages.is_empty(), "no pages under {}", root.display());

    let mut timings: Vec<(Duration, usize, &Path)> = Vec::new();
    let mut failures: Vec<String> = Vec::new();
    let mut checked = 0;
    let mut skipped = 0;
    let mut bytes = 0;
    let started = Instant::now();
    for page in &pages {
        let name = page
            .strip_prefix(&root)
            .unwrap_or(page)
            .display()
            .to_string();
        let Ok(text) = fs::read_to_string(page) else {
            failures.push(format!("{name}: not UTF-8"));
            continue;
        };
        bytes += text.len();
        let start = Instant::now();
        let result = panic::catch_unwind(|| {
            let document = parse(&text);
            let _ = extract(&document);
            document
        });
        let elapsed = start.elapsed();
        let Ok(document) = result else {
            failures.push(format!("{name}: parse panicked"));
            continue;
        };
        timings.push((elapsed, text.len(), page));
        let report = common::check(&text, &document);
        checked += report.checked;
        skipped += report.skipped;
        failures.extend(
            report
                .errors
                .iter()
                .take(5)
                .map(|error| format!("{name}: {error}")),
        );
    }
    let total = started.elapsed();

    let parse_total: Duration = timings.iter().map(|t| t.0).sum();
    let mut sorted: Vec<Duration> = timings.iter().map(|t| t.0).collect();
    sorted.sort();
    let at = |q: f64| sorted[((sorted.len() - 1) as f64 * q).round() as usize];
    println!("{} pages, {:.1} MB", pages.len(), bytes as f64 / 1e6);
    println!(
        "parse + extract: total {:.0} ms, median {:.3} ms, p95 {:.3} ms, max {:.2} ms",
        ms(parse_total),
        ms(at(0.5)),
        ms(at(0.95)),
        ms(at(1.0))
    );
    timings.sort_by_key(|t| std::cmp::Reverse(t.0));
    for (elapsed, size, page) in timings.iter().take(3) {
        let name = page.strip_prefix(&root).unwrap_or(page).display();
        println!(
            "  slowest: {:.2} ms, {} KB, {name}",
            ms(*elapsed),
            size / 1000
        );
    }
    println!(
        "span check: {checked} nodes checked, {skipped} skipped, run with the check {:.1} s",
        total.as_secs_f64()
    );
    println!("{} failures", failures.len());
    for failure in failures.iter() {
        println!("  {failure}");
    }
    assert!(failures.is_empty(), "{} pages break a rule", failures.len());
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
