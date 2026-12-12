//! The check an agent or `kioku app check` runs on an app: its manifest's problems, and a scan of its scripts and
//! pages for what its frame refuses at run time, such as a direct `fetch`, so the agent learns it before the person
//! opens a page, and whether each script parses, see `syntax`. The scan reads text, so it can't see a call built at run
//! time; the frame's policy still holds.

use super::{syntax, AppInfo};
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
    if let Some(manifest) = &app.manifest {
        for message in super::icon::findings(&folder, manifest) {
            findings.push(Finding {
                at: manifest.icon.clone().unwrap_or_default(),
                message,
            });
        }
    }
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
        let mut messages = scan(&text, app.manifest.as_ref(), is_page);
        if let Some(error) = is_script.then(|| syntax::module_error(&text)).flatten() {
            messages.insert(0, format!("doesn't parse, {error}; the page's script stops there and its block stays empty"));
        }
        messages.extend(missing_files(&folder, &rel, &text, is_page));
        for message in messages {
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
            note(format!("uses {name}, which an app's frame doesn't have; keep a block's state in its data with `kioku.block.setData`, or values for this device with `kioku.storage`"));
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
        for tag in tags(text) {
            if tag.name == "script" && tag.attribute("src").is_none() && tag.has_body {
                note("has an inline <script>, which the frame's policy refuses; move it into a file beside the page and load it with <script type=\"module\" src=\"…\">".to_string());
            }
            if let Some((name, _)) = tag
                .attributes
                .iter()
                .find(|(name, _)| name.len() > 2 && name.starts_with("on"))
            {
                note(format!("has an inline {name}=\"…\" handler, which the frame's policy refuses; add a listener in the page's script with addEventListener"));
            }
            for url in tag.loads() {
                if is_remote(url) {
                    note(format!("loads {url} from the web, which the frame refuses; copy the file into the app's folder"));
                }
            }
        }
    }
    return found;
}

/// A tag of a page: its lowercase name, its attributes, and for a `<script>` whether it holds code of its own
struct Tag {
    name: String,
    attributes: Vec<(String, String)>,
    has_body: bool,
}

impl Tag {
    fn attribute(&self, name: &str) -> Option<&str> {
        return self
            .attributes
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.as_str());
    }

    /// The URLs the page loads for this tag, which its policy holds to the app's own files
    fn loads(&self) -> Vec<&str> {
        let names: &[&str] = match self.name.as_str() {
            "script" | "img" | "source" | "audio" | "video" | "track" | "iframe" | "embed" => {
                &["src", "poster"]
            }
            "link" => &["href"],
            "object" => &["data"],
            _ => &[],
        };
        return names
            .iter()
            .filter_map(|name| self.attribute(name))
            .collect();
    }
}

/// The tags of a page, read loosely: comments and the text of `<script>` and `<style>` are skipped
fn tags(html: &str) -> Vec<Tag> {
    let mut found = Vec::new();
    let bytes = html.as_bytes();
    let mut at = 0;
    while let Some(open) = html[at..].find('<') {
        at += open + 1;
        if html[at..].starts_with("!--") {
            at = html[at..]
                .find("-->")
                .map_or(html.len(), |end| at + end + 3);
            continue;
        }
        let name_len = html[at..]
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '-'))
            .unwrap_or(html.len() - at);
        if name_len == 0 {
            continue;
        }
        let name = html[at..at + name_len].to_ascii_lowercase();
        at += name_len;
        let mut attributes = Vec::new();
        loop {
            while at < bytes.len() && (bytes[at].is_ascii_whitespace() || bytes[at] == b'/') {
                at += 1;
            }
            if at >= bytes.len() || bytes[at] == b'>' {
                at = (at + 1).min(html.len());
                break;
            }
            let end = html[at..]
                .find(|c: char| c.is_whitespace() || c == '=' || c == '>' || c == '/')
                .map_or(html.len(), |end| at + end);
            let attribute = html[at..end].to_ascii_lowercase();
            at = end;
            let mut value = String::new();
            if html[at..].starts_with('=') {
                at += 1;
                let quote = html[at..]
                    .chars()
                    .next()
                    .filter(|c| matches!(c, '"' | '\''));
                if let Some(quote) = quote {
                    let close = html[at + 1..]
                        .find(quote)
                        .map_or(html.len(), |end| at + 1 + end);
                    value = html[at + 1..close].to_string();
                    at = (close + 1).min(html.len());
                } else {
                    let close = html[at..]
                        .find(|c: char| c.is_whitespace() || c == '>')
                        .map_or(html.len(), |end| at + end);
                    value = html[at..close].to_string();
                    at = close;
                }
            }
            if attribute.is_empty() {
                at += 1;
                continue;
            }
            attributes.push((attribute, value));
        }
        let mut has_body = false;
        if name == "script" || name == "style" {
            let close = format!("</{name}");
            let end = html[at..]
                .to_ascii_lowercase()
                .find(&close)
                .map_or(html.len(), |end| at + end);
            has_body = !html[at..end].trim().is_empty();
            at = end;
        }
        found.push(Tag {
            name,
            attributes,
            has_body,
        });
    }
    return found;
}

fn is_remote(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    return lower.starts_with("http:") || lower.starts_with("https:") || lower.starts_with("//");
}

/// The app's own files a page or script loads, by a relative path, that its folder doesn't have, and packages a
/// script imports by name, which a page without a build step can't
fn missing_files(folder: &Path, rel: &str, text: &str, is_page: bool) -> Vec<String> {
    let mut found = Vec::new();
    let dir = rel.rsplit_once('/').map_or("", |(dir, _)| dir);
    let mut wanted: Vec<String> = Vec::new();
    if is_page {
        for tag in tags(text) {
            wanted.extend(tag.loads().into_iter().map(str::to_string));
        }
    } else {
        for specifier in imports(text) {
            if specifier.starts_with("./") || specifier.starts_with("../") || is_remote(&specifier)
            {
                wanted.push(specifier);
            } else {
                let message = format!("imports {specifier}, a package, which a page without a build step can't; copy its file into the app's folder and import it by a path such as ./{specifier}.js");
                if !found.contains(&message) {
                    found.push(message);
                }
            }
        }
    }
    for url in wanted {
        let path = url.split(['?', '#']).next().unwrap_or_default();
        let lower = path.to_ascii_lowercase();
        if path.is_empty()
            || path.starts_with('/')
            || is_remote(path)
            || lower.starts_with("data:")
            || lower.starts_with("blob:")
        {
            continue;
        }
        let message = match resolve(dir, path) {
            Some(file) if folder.join(&file).is_file() => continue,
            Some(file) => format!("loads {url}, but the app's folder has no {file}; add the file or fix the path"),
            None => format!("loads {url}, which is outside the app's folder, so the frame refuses it; copy the file into the folder"),
        };
        if !found.contains(&message) {
            found.push(message);
        }
    }
    return found;
}

/// `path` relative to the folder `dir` of the app, `None` when it leaves the app's folder
fn resolve(dir: &str, path: &str) -> Option<String> {
    let mut parts: Vec<&str> = dir.split('/').filter(|part| !part.is_empty()).collect();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    return Some(parts.join("/"));
}

/// What a script's `import` and `export … from` statements and `import('…')` calls name
fn imports(script: &str) -> Vec<String> {
    let mut found = Vec::new();
    for line in script.lines() {
        let line = line.trim_start();
        let statement = line.starts_with("import ")
            || line.starts_with("import'")
            || line.starts_with("import\"")
            || line.starts_with("export ");
        if !statement {
            continue;
        }
        let rest = match line.rfind(" from") {
            Some(at) => &line[at + 5..],
            None if line.starts_with("import") => &line[6..],
            None => continue,
        };
        let rest = rest.trim_start();
        if let Some(quote) = rest.chars().next().filter(|c| matches!(c, '\'' | '"')) {
            if let Some(end) = rest[1..].find(quote) {
                found.push(rest[1..1 + end].to_string());
            }
        }
    }
    found.extend(literals_after(script, "import("));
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
        // An inline script, an inline handler and an image from the web; a module script beside the page and code in
        // a script's text that looks like a tag are fine
        let page = "<!doctype html><head><script type=\"module\" src=\"main.js\"></script><script>\n  if (a <b) go();\n</script></head><body><button onclick=\"go()\">Go</button><img src='https://example.com/a.png'></body>";
        let found = scan(page, manifest.as_ref(), true);
        assert_eq!(found.len(), 3, "{found:#?}");
        assert!(found[0].contains("inline <script>"));
        assert!(found[1].contains("onclick"));
        assert!(found[2].contains("https://example.com/a.png"));

        // Files a page or script loads that the app's folder doesn't have
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("main.js"), "").unwrap();
        fs::create_dir(dir.path().join("lib")).unwrap();
        fs::write(dir.path().join("lib/util.js"), "").unwrap();
        let page = "<link rel=\"stylesheet\" href=\"main.css\"><script type=\"module\" src=\"./main.js?v=1\"></script><img src=\"data:image/png;base64,x\">";
        let found = missing_files(dir.path(), "page.html", page, true);
        assert_eq!(found.len(), 1, "{found:#?}");
        assert!(found[0].contains("no main.css"));
        let script = "import { a } from './util.js';\nimport b from \"../main.js\";\nimport dayjs from 'dayjs';\nexport { c } from './gone.js';\nconst d = await import('../../x.js');";
        let found = missing_files(dir.path(), "lib/view.js", script, false);
        assert_eq!(found.len(), 3, "{found:#?}");
        assert!(found.iter().any(|f| f.contains("dayjs, a package")));
        assert!(found.iter().any(|f| f.contains("no lib/gone.js")));
        assert!(found.iter().any(|f| f.contains("outside the app's folder")));

        assert_eq!(
            report("example.hello", &[]),
            "No problems found in example.hello."
        );
    }
}
