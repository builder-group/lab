//! The check an agent or `kioku app check` runs on an app: its manifest's problems, and a scan of its scripts and
//! pages for what its frame refuses at run time, such as a direct `fetch`, so the agent learns it before the person
//! opens a page. The scan reads text, so it can't see a call built at run time; the frame's policy still holds.

use super::AppInfo;
use kioku_format::apps::{origin_allowed, origin_of, Access, Manifest, PermissionKind};
use std::fs;
use std::path::Path;

/// One finding of the check, in the file it is in, `app.yaml` for the manifest's
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Finding {
    /// The file, or the manifest's field
    pub at: String,
    pub message: String,
}

/// What is wrong with the app: its problems, then what the scan of its files finds
pub fn check(root: &Path, app: &AppInfo) -> Vec<Finding> {
    let mut findings: Vec<Finding> = app
        .problems
        .iter()
        .map(|problem| Finding {
            at: format!("app.yaml {}", problem.field),
            message: problem.message.clone(),
        })
        .collect();
    let folder = super::folder_of(root, &app.id);
    let mut files = Vec::new();
    collect(&folder, "", &mut files);
    files.sort();
    for rel in files {
        let is_script = rel.ends_with(".js") || rel.ends_with(".mjs");
        let is_page = rel.ends_with(".html") || rel.ends_with(".htm");
        if !is_script && !is_page {
            continue;
        }
        let Ok(text) = fs::read_to_string(folder.join(&rel)) else {
            continue;
        };
        for message in scan(&text, app.manifest.as_ref(), is_page) {
            findings.push(Finding {
                at: rel.clone(),
                message,
            });
        }
    }
    return findings;
}

/// The check as `check_app` and `kioku app check` print it
pub fn report(id: &str, findings: &[Finding]) -> String {
    if findings.is_empty() {
        return format!("No problems found in {id}.");
    }
    let mut text = format!("{} problem(s) in {id}:\n", findings.len());
    for (i, finding) in findings.iter().enumerate() {
        text.push_str(&format!("{}. {}: {}\n", i + 1, finding.at, finding.message));
    }
    return text;
}

fn collect(folder: &Path, prefix: &str, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        let rel = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        match entry.file_type() {
            Ok(t) if t.is_dir() => collect(&entry.path(), &rel, out),
            Ok(t) if t.is_file() => out.push(rel),
            _ => {}
        }
    }
}

/// What one script or page does that its frame refuses
fn scan(text: &str, manifest: Option<&Manifest>, is_page: bool) -> Vec<String> {
    let mut found = Vec::new();
    let mut note = |message: String| {
        if !found.contains(&message) {
            found.push(message);
        }
    };
    if has_call(text, "fetch(") {
        note("calls fetch directly, which the frame refuses; use `kioku.fetch(url)` to an origin app.yaml declares".to_string());
    }
    for name in ["XMLHttpRequest", "WebSocket", "EventSource"] {
        if text.contains(&format!("new {name}")) {
            note(format!("uses {name}, which the frame refuses; use `kioku.fetch(url)` to an origin app.yaml declares"));
        }
    }
    for name in ["localStorage", "sessionStorage", "indexedDB"] {
        if text.contains(name) {
            note(format!("uses {name}, which an app's frame doesn't have; keep a block's state in its data with `kioku.block.setData`"));
        }
    }
    for url in literals_after(text, "kioku.fetch(") {
        let declared = manifest.is_some_and(|m| origin_allowed(m, &url));
        if let (false, Some(origin)) = (declared, origin_of(&url)) {
            note(format!(
                "fetches {origin}, which app.yaml doesn't declare; add `- network: {origin}` with a reason to its permissions"
            ));
        }
    }
    let uses_rows = text.contains("kioku.rows.") || text.contains("kioku.open(");
    let reads_databases = manifest.is_some_and(|m| {
        m.permissions
            .iter()
            .any(|p| p.kind == PermissionKind::Database && p.can.contains(&Access::Read))
    });
    if uses_rows && !reads_databases {
        note("uses kioku.rows or kioku.open, but app.yaml asks for no database permission; add `- database: <key>` with `can: [read]` and a reason".to_string());
    }
    if is_page {
        let lower = text.to_ascii_lowercase();
        let remote = [
            "<script src=\"http",
            "<script src='http",
            "<link href=\"http",
            "<link rel=\"stylesheet\" href=\"http",
        ];
        if remote.iter().any(|tag| lower.contains(tag)) {
            note("loads a script or style from the web, which the frame refuses; copy the file into the app's folder".to_string());
        }
    }
    return found;
}

/// Whether `text` calls `name` itself, not as a method like `kioku.fetch(` or a word like `prefetch(`
fn has_call(text: &str, name: &str) -> bool {
    let mut from = 0;
    while let Some(found) = text[from..].find(name) {
        let at = from + found;
        let before = text[..at].chars().next_back();
        if !before.is_some_and(|c| c == '.' || c == '_' || c == '$' || c.is_alphanumeric()) {
            return true;
        }
        from = at + name.len();
    }
    return false;
}

/// The string literals right after each `call`, such as the URL of `kioku.fetch('https://…')`
fn literals_after(text: &str, call: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(at) = text[from..].find(call) {
        let start = from + at + call.len();
        let rest = text[start..].trim_start();
        if let Some(quote) = rest
            .chars()
            .next()
            .filter(|c| matches!(c, '\'' | '"' | '`'))
        {
            if let Some(end) = rest[1..].find(quote) {
                found.push(rest[1..1 + end].to_string());
            }
        }
        from = start;
    }
    return found;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_what_the_frame_refuses() {
        let manifest = kioku_format::apps::read(
            "id: example.hello\nname: Hello\nversion: 0.1.0\ndescription: x\napi: 1\npermissions:\n  - network: https://api.example.com\n    reason: Data.\n",
            "example.hello",
        )
        .0;
        let script = "await fetch('/x'); kioku.fetch('https://api.example.com/a'); kioku.fetch(\"https://evil.example/b\"); localStorage.x = 1; kioku.rows.list('days'); prefetch(); kioku.fetch(url)";
        let found = scan(script, manifest.as_ref(), false);
        assert_eq!(found.len(), 4, "{found:#?}");
        assert!(found[0].contains("fetch directly"));
        assert!(found
            .iter()
            .any(|f| f.contains("https://evil.example") && !f.contains("api.example.com")));
        assert!(found.iter().any(|f| f.contains("localStorage")));
        assert!(found.iter().any(|f| f.contains("kioku.rows")));
        assert!(scan(
            "kioku.fetch('https://api.example.com/a')",
            manifest.as_ref(),
            false
        )
        .is_empty());
        let page = "<script src=\"https://cdn.example.com/x.js\"></script>";
        assert_eq!(scan(page, manifest.as_ref(), true).len(), 1);
        assert_eq!(
            report("example.hello", &[]),
            "No problems found in example.hello."
        );
    }
}
