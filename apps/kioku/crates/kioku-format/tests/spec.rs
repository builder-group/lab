//! The workspace format's examples, taken from `SPEC.md` and `COMPATIBILITY.md` by their anchors:
//!
//! - `read-…` reads as its `Reads:` line states: a page's title, or which page each link names in the pages its
//!   `Workspace:` line lists
//! - `ex-…` is what a writer writes from what its `Writes:` line states: properties written one key at a time, links
//!   to the pages it names, or the `read-…` example before it with its paragraph edited
//!
//! The spec's table of titles and file names is checked too. Every failure is listed, so one run shows how far the
//! crate is from the spec.

use std::fs;
use std::path::Path;

use kioku_format::links::{resolve, target_for, Pages, Resolved};
use kioku_format::names::{self, same, stem_of, NameStyle};
use kioku_format::title::Days;
use kioku_format::{frontmatter, title};
use kioku_markdown::{parse, serialize, BlockKind, EditBlock, EditDocument};
use serde_json::{Map, Value};

struct Example {
    id: String,
    text: String,
    /// The lines after its block, up to the next example or heading
    after: Vec<String>,
}

impl Example {
    /// The rest of the line that starts with `label`
    fn line(&self, label: &str) -> Option<&str> {
        self.after.iter().find_map(|line| line.strip_prefix(label))
    }
}

fn document(name: &str) -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(name);
    fs::read_to_string(path).expect(name)
}

/// The examples of both documents, each document's in its order, so a `Writes:` line can name the one before it
fn examples() -> Vec<Example> {
    let mut out = Vec::new();
    for name in ["SPEC.md", "COMPATIBILITY.md"] {
        out.extend(examples_in(&document(name)));
    }
    let mut ids: Vec<&str> = out.iter().map(|e| e.id.as_str()).collect();
    ids.sort();
    for pair in ids.windows(2) {
        assert_ne!(pair[0], pair[1], "two examples are {}", pair[0]);
    }
    out
}

fn examples_in(spec: &str) -> Vec<Example> {
    let lines: Vec<&str> = spec.lines().collect();
    let mut out: Vec<Example> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let Some(id) = lines[i]
            .strip_prefix("<a id=\"")
            .and_then(|rest| rest.strip_suffix("\"></a>"))
        else {
            i += 1;
            continue;
        };
        let mut j = i + 1;
        while !lines[j].starts_with('`') {
            j += 1;
        }
        let ticks = lines[j].bytes().take_while(|&b| b == b'`').count();
        assert_eq!(&lines[j][ticks..], "md", "{id}: the example is an md block");
        let close = "`".repeat(ticks);
        let mut k = j + 1;
        let mut text = String::new();
        while lines[k] != close {
            text.push_str(lines[k]);
            text.push('\n');
            k += 1;
        }
        let after = lines[k + 1..]
            .iter()
            .take_while(|l| !l.starts_with("<a id=") && !l.starts_with('#'))
            .filter(|l| !l.trim().is_empty())
            .map(|l| l.to_string())
            .collect();
        out.push(Example {
            id: id.to_string(),
            text,
            after,
        });
        i = k + 1;
    }
    out
}

#[test]
fn every_example_states_what_it_shows() {
    let examples = examples();
    assert!(examples.len() >= 8, "{} examples", examples.len());
    for example in &examples {
        let label = match &example.id {
            id if id.starts_with("read-") => "Reads: ",
            id if id.starts_with("ex-") => "Writes: ",
            id => panic!("{id} is neither ex- nor read-"),
        };
        assert!(
            example.line(label).is_some(),
            "{} has no {label}line",
            example.id
        );
    }
}

#[test]
fn read_examples_read_as_stated() {
    let mut failures = Vec::new();
    for example in examples().iter().filter(|e| e.id.starts_with("read-")) {
        let pages = workspace(example);
        let reads = example.line("Reads: ").unwrap();
        for statement in reads.split("; ") {
            if let Err(error) = holds(statement, example, &pages) {
                failures.push(format!("{}: {statement}: {error}", example.id));
            }
        }
    }
    report(failures);
}

#[test]
fn canonical_examples_are_what_a_writer_writes() {
    let mut failures = Vec::new();
    let all = examples();
    for (i, example) in all.iter().enumerate() {
        let Some(writes) = example.line("Writes: ") else {
            continue;
        };
        let written = if writes == "its title and properties, one key at a time" {
            properties_written(&example.text)
        } else if let Some(paths) = writes.strip_prefix("links to ") {
            links_written(example, &backticked(paths))
        } else if let Some(rest) = writes.strip_prefix("the title with the words \"") {
            title_written(example, rest)
        } else if writes.ends_with("with its paragraph edited") {
            let before = &all[i.checked_sub(1).expect("an example before")];
            assert_eq!(writes, format!("`{}` with its paragraph edited", before.id));
            paragraph_edited(&before.text, &example.text)
        } else {
            panic!(
                "{}: a Writes: line this test doesn't know: {writes}",
                example.id
            );
        };
        match written {
            Ok(text) if text == example.text => {}
            Ok(text) => failures.push(format!(
                "{}:\n--- expected\n{}--- written\n{text}",
                example.id, example.text
            )),
            Err(error) => failures.push(format!("{}: {error}", example.id)),
        }
    }
    report(failures);
}

#[test]
fn titles_get_the_file_names_of_the_table() {
    let mut checked = 0;
    // The table of section 3, since other sections have tables of two columns too
    let spec = document("SPEC.md");
    let names = spec
        .split("\n## 3. Names")
        .nth(1)
        .and_then(|rest| rest.split("\n## ").next())
        .expect("section 3");
    for line in names.lines() {
        let cells: Vec<&str> = line.split(" | ").collect();
        let [first, file] = cells.as_slice() else {
            continue;
        };
        let Some(file) = file.strip_prefix('`').and_then(|f| f.strip_suffix("` |")) else {
            continue;
        };
        let title = match first.strip_prefix("| ") {
            Some("empty") => "",
            Some(cell) => cell.trim_matches('`'),
            None => continue,
        };
        checked += 1;
        assert_eq!(
            format!(
                "{}.md",
                names::file_name(&title::words_alone(title, Days::Written), NameStyle::Slug)
            ),
            file,
            "{title:?}"
        );
    }
    assert!(checked >= 8, "{checked} rows");
}

fn report(failures: Vec<String>) {
    assert!(
        failures.is_empty(),
        "{} examples fail:\n\n{}",
        failures.len(),
        failures.join("\n\n")
    );
}

// MARK: - Reading

/// Whether a `Reads:` statement holds for the example in `pages`
fn holds(statement: &str, example: &Example, pages: &Workspace) -> Result<(), String> {
    let quoted = backticked(statement);
    if let Some(rest) = statement.split_once(" is titled \"").map(|(_, rest)| rest) {
        let expected = &rest[..rest.find('"').ok_or("an unclosed title")?];
        let read = title::read(&quoted[0], &example.text).words(Days::Written);
        return (read == expected)
            .then_some(())
            .ok_or(format!("titled {read:?}"));
    }
    let target = quoted[0]
        .strip_prefix("[[")
        .and_then(|t| t.strip_suffix("]]"))
        .ok_or("a statement of a title or a link")?;
    let read = resolve(pages, "", target);
    let expected = if statement.ends_with(" is ambiguous") {
        matches!(read, Resolved::Ambiguous(_))
    } else if statement.contains(" names ") {
        read == Resolved::Page(quoted[1].clone())
    } else {
        return Err("a statement this test doesn't know".into());
    };
    expected.then_some(()).ok_or(format!("reads as {read:?}"))
}

/// The pages of an example's `Workspace:` line: `` `path` "Title" also "Alias" ``, separated by commas
#[derive(Default)]
struct Workspace {
    pages: Vec<(String, String, Vec<String>)>,
}

fn workspace(example: &Example) -> Workspace {
    let mut out = Workspace::default();
    let Some(line) = example.line("Workspace: ") else {
        return out;
    };
    for entry in line.split(", `") {
        let entry = entry.trim_start_matches('`');
        let (path, rest) = entry.split_once('`').expect("a path in backticks");
        let quoted: Vec<&str> = rest.split('"').skip(1).step_by(2).collect();
        let (title, aliases) = quoted.split_first().expect("a title in quotes");
        out.pages.push((
            path.to_string(),
            title.to_string(),
            aliases.iter().map(|a| a.to_string()).collect(),
        ));
    }
    out
}

impl Pages for Workspace {
    fn named(&self, name: &str) -> Vec<String> {
        self.pages
            .iter()
            .filter(|(path, _, _)| same(stem_of(path), name))
            .map(|(path, _, _)| path.clone())
            .collect()
    }

    fn titled(&self, title: &str) -> Vec<String> {
        self.pages
            .iter()
            .filter(|(_, t, aliases)| same(t, title) || aliases.iter().any(|a| same(a, title)))
            .map(|(path, _, _)| path.clone())
            .collect()
    }

    fn databases(&self) -> Vec<(String, String)> {
        Vec::new()
    }

    fn is_database(&self, _: &str) -> bool {
        false
    }
}

/// The texts between backticks
fn backticked(text: &str) -> Vec<String> {
    text.split('`')
        .skip(1)
        .step_by(2)
        .map(|s| s.to_string())
        .collect()
}

// MARK: - Writing

/// The page's body with its title and then each property set one at a time, in the order the example has them
fn properties_written(text: &str) -> Result<String, String> {
    let split = frontmatter::split(text).ok_or("no frontmatter")?;
    let properties = frontmatter::read(text).map_err(|e| format!("{e:?}"))?;
    let keys: Vec<&str> = split
        .yaml
        .lines()
        .filter(|line| !line.starts_with([' ', '-']))
        .filter_map(|line| line.split_once(':').map(|(key, _)| key.trim_matches('"')))
        .collect();
    let title = properties[title::TITLE_KEY].as_str().ok_or("a title")?;
    let mut written = title::with_title(split.body, title, true).map_err(|e| format!("{e:?}"))?;
    for key in keys.iter().filter(|key| **key != title::TITLE_KEY) {
        let mut set = Map::new();
        set.insert(
            key.to_string(),
            properties.get(*key).cloned().unwrap_or(Value::Null),
        );
        written = frontmatter::set(&written, &set, &[]).map_err(|e| format!("{e:?}"))?;
    }
    Ok(written)
}

/// The example's page as a writer writes it with its title alone, after checking that the title's words, its links
/// read in the example's workspace, are those `rest` starts with and name the file it names
fn title_written(example: &Example, rest: &str) -> Result<String, String> {
    let (expected, rest) = rest.split_once('"').ok_or("an unclosed title")?;
    let file = backticked(rest).pop().ok_or("a file name")?;
    let pages = workspace(example);
    let written = title::read("page.md", &example.text).written;
    let words = title::words(&written, Days::Written, |target| {
        match resolve(&pages, "", target) {
            Resolved::Page(path) => pages
                .pages
                .iter()
                .find(|(p, _, _)| *p == path)
                .map(|(_, title, _)| title.clone()),
            _ => None,
        }
    });
    if words != expected {
        return Err(format!("its words are {words:?}"));
    }
    let named = format!("{}.md", names::file_name(&words, NameStyle::Slug));
    if named != file {
        return Err(format!("named {named}"));
    }
    title::with_title("", &written, true).map_err(|e| format!("{e:?}"))
}

/// The example's text with each link's target as a writer writes it for the page it names, in order, after checking
/// that each target names that page in the example's workspace
fn links_written(example: &Example, paths: &[String]) -> Result<String, String> {
    let pages = workspace(example);
    let links = kioku_markdown::extract(&parse(&example.text)).links;
    if links.len() != paths.len() {
        return Err(format!("{} links for {} pages", links.len(), paths.len()));
    }
    let mut written = String::new();
    let mut last = 0;
    for (link, path) in links.iter().zip(paths) {
        if resolve(&pages, "", &link.target) != Resolved::Page(path.clone()) {
            return Err(format!("[[{}]] doesn't name {path}", link.target));
        }
        let source = &example.text[link.span.start..link.span.end];
        let at = link.span.start + source.find(&link.target).ok_or("the target in its link")?;
        written.push_str(&example.text[last..at]);
        written.push_str(&target_for(path));
        last = at + link.target.len();
    }
    written.push_str(&example.text[last..]);
    Ok(written)
}

/// `before` with its first paragraph written as the one in `after` is, every other block kept, as an editor saves
/// it; the title it read stays what it was
fn paragraph_edited(before: &str, after: &str) -> Result<String, String> {
    let document = parse(before);
    let edited = parse(after);
    let position = document
        .blocks
        .iter()
        .position(|b| matches!(b.kind, BlockKind::Paragraph { .. }))
        .ok_or("a paragraph")?;
    let mut edit = EditDocument::untouched(&document);
    let mut node = EditBlock::written(&edited.blocks[position]);
    if let EditBlock::Node(node) = &mut node {
        node.span = Some(document.blocks[position].span);
    }
    edit.blocks[position] = node;
    let output = serialize(&edit, before).map_err(|e| format!("{e:?}"))?;
    if title::read("page.md", &output.text) != title::read("page.md", before) {
        return Err("the edit changed the title".into());
    }
    Ok(output.text)
}
