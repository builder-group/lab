//! A property's new name in every `database.yaml` that names it, for `Op::RenameProperty`:
//!
//! - in its own database: the property itself, or a relation's `reverse:` in another database when it is that other
//!   side; a rollup's `relation:` and a date match's `match_date:`; and its views' sorts, groups, filters, columns,
//!   wrapped columns, widths, calculations and a gallery's `preview:`
//! - in any database: a rollup's `property:` that reads it through its relation, and a formula's `prop("…")` that
//!   reads it, of the formula's own row or of a related row, such as `current.prop("…")` in `map`
//!
//! What a name refers to comes from the databases' relations, so a property of the same name in another database
//! stays as it is, and a related row whose database a formula doesn't say stays too.
//!
//! A file changes only the lines of the names it renames, each written in its own quotes, and the result must read
//! as the file read as YAML with those names renamed, so a file whose YAML can't be changed so is refused rather
//! than written wrong.

use super::formula::{self, Expr};
use super::schema::{Kind, RollupFunction, Schemas};
use kioku_format::yaml;
use serde_json::Value;
use yaml_rust2::parser::{Event, MarkedEventReceiver, Parser};
use yaml_rust2::scanner::{Marker, TScalarStyle};

/// The new text of `folder`'s `database.yaml`, `text`, with the property `from` of `database` named `to` where the
/// file names it, `None` where it names it nowhere. Fails when the file doesn't read as YAML, or a name can't be
/// changed in its lines.
pub fn in_file(
    text: &str,
    folder: &str,
    schemas: &Schemas,
    database: &str,
    from: &str,
    to: &str,
) -> Result<Option<String>, String> {
    let doc = yaml::to_json(text).map_err(|e| e.to_string())?;
    let rename = Rename {
        folder,
        schemas,
        database,
        from,
        to,
        doc: &doc,
    };
    let edits: Vec<(Scalar, String)> = scalars(text)?
        .into_iter()
        .filter_map(|scalar| {
            let next = rename.of(&scalar)?;
            return Some((scalar, next));
        })
        .collect();
    if edits.is_empty() {
        return Ok(None);
    }
    let mut out = text.to_string();
    let mut expected = doc.clone();
    let mut replacements = Vec::with_capacity(edits.len());
    for (scalar, next) in &edits {
        replacements.push(replacement(text, scalar, next)?);
        expect(&mut expected, scalar, next);
    }
    replacements.sort_by_key(|(span, _)| std::cmp::Reverse(span.start));
    for (span, written) in replacements {
        out.replace_range(span, &written);
    }
    let read = yaml::to_json(&out).map_err(|e| e.to_string())?;
    if read != expected {
        return Err(format!(
            "{from} can't be renamed in {folder}/database.yaml line by line. Rename it there by hand."
        ));
    }
    return Ok(Some(out));
}

/// Whether a property of `folder` is stored in its rows, so a rename renames it there: any but those worked out on
/// reading, a relation's links included
pub fn is_stored(schemas: &Schemas, folder: &str, name: &str) -> bool {
    let Some(property) = schemas.get(folder).and_then(|s| s.property(name)) else {
        return false;
    };
    return matches!(property.kind, Kind::Relation { .. }) || !property.kind.is_computed();
}

struct Rename<'a> {
    folder: &'a str,
    schemas: &'a Schemas,
    database: &'a str,
    from: &'a str,
    to: &'a str,
    doc: &'a Value,
}

impl Rename<'_> {
    /// The scalar's new value, or `None` when it doesn't name the property
    fn of(&self, scalar: &Scalar) -> Option<String> {
        let is_own = self.folder == self.database;
        let names = scalar.value == self.from;
        return match scalar.path.as_slice() {
            [Seg::Key(top), Seg::Index(i), Seg::Key(key)]
                if top == "properties" && !scalar.is_key =>
            {
                let property = &self.doc["properties"][*i];
                let renames = match key.as_str() {
                    // A rollup's relation and a date match's date are properties of the database declaring them
                    "name" | "relation" | "match_date" => is_own && names,
                    "property" => {
                        names && self.rollup_target(property).as_deref() == Some(self.database)
                    }
                    "reverse" => {
                        names && self.relation_target(property).as_deref() == Some(self.database)
                    }
                    "formula" => return self.formula(&scalar.value),
                    _ => false,
                };
                renames.then(|| self.to.to_string())
            }
            [Seg::Key(top), Seg::Index(_), view @ ..] if top == "views" && is_own && names => {
                is_view_name(view, scalar.is_key).then(|| self.to.to_string())
            }
            _ => None,
        };
    }

    /// The database whose rows a rollup reads, through its relation
    fn rollup_target(&self, property: &Value) -> Option<String> {
        if property["type"].as_str() != Some("rollup") {
            return None;
        }
        return rows_of(self.schemas, self.folder, property["relation"].as_str()?);
    }

    /// The database a relation links to
    fn relation_target(&self, property: &Value) -> Option<String> {
        if property["type"].as_str() != Some("relation") {
            return None;
        }
        return match &self
            .schemas
            .get(self.folder)?
            .property(property["name"].as_str()?)?
            .kind
        {
            Kind::Relation { database, .. } => Some(database.clone()),
            _ => None,
        };
    }

    /// The formula with every `prop("…")` naming the property renamed, `None` when it names none or doesn't parse
    fn formula(&self, source: &str) -> Option<String> {
        let expr = formula::parse(source).ok()?;
        let names = formula::prop_names(source).ok()?;
        let mut read = Vec::with_capacity(names.len());
        let mut scope = FormulaScope {
            schemas: self.schemas,
            own: self.folder,
            current: Vec::new(),
            bound: Vec::new(),
        };
        scope.visit(&expr, &mut read);
        // Every name is a `prop` the parser made, in the same order, or what each reads can't be told
        let is_aligned = read.len() == names.len()
            && read
                .iter()
                .zip(&names)
                .all(|((name, _), at)| *name == at.name);
        if !is_aligned {
            return None;
        }
        let quoted = serde_json::to_string(self.to).ok()?;
        let mut out = source.to_string();
        let mut changed = false;
        for ((name, of), at) in read.iter().zip(&names).rev() {
            if name == self.from && of.as_deref() == Some(self.database) {
                out.replace_range(at.span.clone(), &quoted);
                changed = true;
            }
        }
        return changed.then_some(out);
    }
}

/// Whether a scalar under a view, at `path` from the view, names one of its database's properties
fn is_view_name(path: &[Seg], is_key: bool) -> bool {
    let key = |at: usize| match path.get(at) {
        Some(Seg::Key(key)) => Some(key.as_str()),
        _ => None,
    };
    if is_key {
        // Widths and calculations are keyed by the property
        return path.len() == 2 && matches!(key(0), Some("widths" | "calculate"));
    }
    return match path {
        // Sorts, `group_by: { property }` and filters at any depth
        [.., Seg::Key(last)] if last == "property" => true,
        [Seg::Key(key)] => key == "group_by" || key == "preview",
        [Seg::Key(key), Seg::Index(_)] => key == "columns" || key == "wrap",
        _ => false,
    };
}

/// The database whose rows `name`, a property of `folder`, holds: a relation's target, the database declaring a
/// reverse side, or a `show` rollup of the related rows themselves
fn rows_of(schemas: &Schemas, folder: &str, name: &str) -> Option<String> {
    return match &schemas.get(folder)?.property(name)?.kind {
        Kind::Relation { database, .. } | Kind::Reverse { database, .. } => Some(database.clone()),
        Kind::Rollup {
            relation,
            property,
            function: RollupFunction::Show,
        } if property == "Name" => rows_of(schemas, folder, relation),
        _ => None,
    };
}

/// What a formula's `prop`s read: the database of the row each reads, where the formula says it
struct FormulaScope<'a> {
    schemas: &'a Schemas,
    own: &'a str,
    /// `current` in `map`, `filter` and the like, innermost last
    current: Vec<Option<String>>,
    /// `let`'s names, innermost last
    bound: Vec<(String, Option<String>)>,
}

/// The functions that compute their second argument once per item, with the item as `current`
const ITEM_FUNCTIONS: [&str; 8] = [
    "map",
    "filter",
    "find",
    "findIndex",
    "some",
    "every",
    "count",
    "sort",
];

/// The functions whose value holds rows of their first argument's database
const ROW_FUNCTIONS: [&str; 9] = [
    "first", "last", "at", "filter", "find", "sort", "reverse", "unique", "slice",
];

impl FormulaScope<'_> {
    /// Each `prop` of `expr` in the order it is written, with the database of the row it reads, `None` where the
    /// formula doesn't say
    fn visit(&mut self, expr: &Expr, read: &mut Vec<(String, Option<String>)>) {
        match expr {
            Expr::Prop(name) => read.push((name.clone(), Some(self.own.to_string()))),
            Expr::PropOf(page, name) => {
                self.visit(page, read);
                let of = self.rows(page);
                read.push((name.clone(), of));
            }
            Expr::Call(name, args)
                if ITEM_FUNCTIONS.contains(&name.as_str()) && args.len() >= 2 =>
            {
                self.visit(&args[0], read);
                let item = self.rows(&args[0]);
                self.current.push(item);
                for arg in &args[1..] {
                    self.visit(arg, read);
                }
                self.current.pop();
            }
            Expr::Call(_, args) | Expr::List(args) => {
                for arg in args {
                    self.visit(arg, read);
                }
            }
            Expr::Let(pairs, body) => {
                let depth = self.bound.len();
                for (name, value) in pairs {
                    self.visit(value, read);
                    let rows = self.rows(value);
                    self.bound.push((name.clone(), rows));
                }
                self.visit(body, read);
                self.bound.truncate(depth);
            }
            Expr::Not(inner) | Expr::Negate(inner) => self.visit(inner, read),
            Expr::Binary(_, left, right) => {
                self.visit(left, read);
                self.visit(right, read);
            }
            Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) | Expr::Var(_) => {}
        }
    }

    /// The database of the rows `expr` is, `None` when it isn't rows or the formula doesn't say
    fn rows(&mut self, expr: &Expr) -> Option<String> {
        return match expr {
            Expr::Prop(name) => rows_of(self.schemas, self.own, name),
            Expr::PropOf(page, name) => {
                let folder = self.rows(page)?;
                rows_of(self.schemas, &folder, name)
            }
            Expr::Var(name) if name == "current" => self.current.last().cloned().flatten(),
            Expr::Var(name) => self
                .bound
                .iter()
                .rev()
                .find(|(bound, _)| bound == name)
                .and_then(|(_, rows)| rows.clone()),
            Expr::Call(name, args) if ROW_FUNCTIONS.contains(&name.as_str()) => {
                self.rows(args.first()?)
            }
            Expr::Let(pairs, body) => {
                let depth = self.bound.len();
                for (name, value) in pairs {
                    let rows = self.rows(value);
                    self.bound.push((name.clone(), rows));
                }
                let rows = self.rows(body);
                self.bound.truncate(depth);
                rows
            }
            _ => None,
        };
    }
}

// MARK: - Scalars in the file

#[derive(Debug, Clone, PartialEq)]
enum Seg {
    Key(String),
    Index(usize),
}

/// A string scalar of the file: where it is, a mapping's key with the key last in its path, and where it starts
#[derive(Debug)]
struct Scalar {
    path: Vec<Seg>,
    value: String,
    style: TScalarStyle,
    is_key: bool,
    is_in_flow: bool,
    /// Its first byte: the quote, its first character, or in a block the first character of its text
    start: usize,
}

/// Every scalar of the file's first document
fn scalars(text: &str) -> Result<Vec<Scalar>, String> {
    let bytes: Vec<usize> = text
        .char_indices()
        .map(|(at, _)| at)
        .chain([text.len()])
        .collect();
    let mut collect = Collect {
        text,
        bytes: &bytes,
        frames: Vec::new(),
        path: Vec::new(),
        found: Vec::new(),
    };
    Parser::new_from_str(text)
        .load(&mut collect, false)
        .map_err(|e| e.to_string())?;
    return Ok(collect.found);
}

enum Frame {
    Mapping {
        key: Option<String>,
        is_at_key: bool,
        is_flow: bool,
        has_seg: bool,
    },
    Sequence {
        next: usize,
        is_flow: bool,
        has_seg: bool,
    },
}

struct Collect<'a> {
    text: &'a str,
    /// The byte each character starts at, since the parser's marks count characters
    bytes: &'a [usize],
    frames: Vec<Frame>,
    path: Vec<Seg>,
    found: Vec<Scalar>,
}

impl Collect<'_> {
    /// The place of a node that starts now in its parent, which moves the parent on
    fn place(&mut self) -> Option<Seg> {
        return match self.frames.last_mut()? {
            Frame::Mapping { key, is_at_key, .. } => {
                if *is_at_key {
                    // A key that is itself a collection: what is in it names nothing
                    *is_at_key = false;
                    *key = None;
                    return None;
                }
                *is_at_key = true;
                key.take().map(Seg::Key)
            }
            Frame::Sequence { next, .. } => {
                *next += 1;
                Some(Seg::Index(*next - 1))
            }
        };
    }

    fn is_in_flow(&self) -> bool {
        return match self.frames.last() {
            Some(Frame::Mapping { is_flow, .. } | Frame::Sequence { is_flow, .. }) => *is_flow,
            None => false,
        };
    }

    fn opens_flow(&self, mark: Marker) -> bool {
        let at = self
            .bytes
            .get(mark.index())
            .copied()
            .unwrap_or(self.text.len());
        return self.is_in_flow() || self.text[at..].starts_with(['{', '[']);
    }
}

impl MarkedEventReceiver for Collect<'_> {
    fn on_event(&mut self, event: Event, mark: Marker) {
        let start = self
            .bytes
            .get(mark.index())
            .copied()
            .unwrap_or(self.text.len());
        match event {
            Event::Scalar(value, style, ..) => {
                let is_in_flow = self.is_in_flow();
                if let Some(Frame::Mapping { key, is_at_key, .. }) = self.frames.last_mut() {
                    if *is_at_key {
                        *is_at_key = false;
                        *key = Some(value.clone());
                        let mut path = self.path.clone();
                        path.push(Seg::Key(value.clone()));
                        self.found.push(Scalar {
                            path,
                            value,
                            style,
                            is_key: true,
                            is_in_flow,
                            start,
                        });
                        return;
                    }
                }
                let mut path = self.path.clone();
                path.extend(self.place());
                self.found.push(Scalar {
                    path,
                    value,
                    style,
                    is_key: false,
                    is_in_flow,
                    start,
                });
            }
            Event::MappingStart(..) | Event::SequenceStart(..) => {
                let is_flow = self.opens_flow(mark);
                let seg = self.place();
                let has_seg = seg.is_some();
                self.path.extend(seg);
                self.frames
                    .push(if matches!(event, Event::MappingStart(..)) {
                        Frame::Mapping {
                            key: None,
                            is_at_key: true,
                            is_flow,
                            has_seg,
                        }
                    } else {
                        Frame::Sequence {
                            next: 0,
                            is_flow,
                            has_seg,
                        }
                    });
            }
            Event::MappingEnd | Event::SequenceEnd => {
                let has_seg = match self.frames.pop() {
                    Some(Frame::Mapping { has_seg, .. } | Frame::Sequence { has_seg, .. }) => {
                        has_seg
                    }
                    None => false,
                };
                if has_seg {
                    self.path.pop();
                }
            }
            Event::Alias(_) => {
                self.place();
            }
            _ => {}
        }
    }
}

/// The bytes a scalar takes in `text` and what replaces them to give it `value`, written as it was: plain where it
/// can be, in its quotes, or as its block
fn replacement(
    text: &str,
    scalar: &Scalar,
    value: &str,
) -> Result<(std::ops::Range<usize>, String), String> {
    let rest = &text[scalar.start..];
    let unchangeable = || format!("{} can't be changed in its line", scalar.value);
    return match scalar.style {
        TScalarStyle::Plain => {
            // A plain scalar over several lines doesn't read as written
            if !rest.starts_with(&scalar.value) {
                return Err(unchangeable());
            }
            let end = scalar.start + scalar.value.len();
            Ok((
                scalar.start..end,
                yaml::string_scalar(value, scalar.is_in_flow),
            ))
        }
        TScalarStyle::SingleQuoted => {
            let end = scalar.start + quoted_len(rest, '\'').ok_or_else(unchangeable)?;
            let written = if value.contains(|c: char| c.is_control()) {
                serde_json::to_string(value).map_err(|e| e.to_string())?
            } else {
                format!("'{}'", value.replace('\'', "''"))
            };
            Ok((scalar.start..end, written))
        }
        TScalarStyle::DoubleQuoted => {
            let end = scalar.start + quoted_len(rest, '"').ok_or_else(unchangeable)?;
            Ok((
                scalar.start..end,
                serde_json::to_string(value).map_err(|e| e.to_string())?,
            ))
        }
        TScalarStyle::Literal | TScalarStyle::Folded => {
            let (body, indent) = block_body(text, scalar.start).ok_or_else(unchangeable)?;
            let lines: Vec<String> = value
                .trim_end_matches('\n')
                .split('\n')
                .map(|line| {
                    return if line.is_empty() {
                        String::new()
                    } else {
                        format!("{indent}{line}")
                    };
                })
                .collect();
            // A folded block reads one line break between lines as a space, and an empty line as a break
            let between = if scalar.style == TScalarStyle::Folded {
                "\n\n"
            } else {
                "\n"
            };
            Ok((body, lines.join(between)))
        }
    };
}

/// The length of a quoted scalar from its opening quote through its closing one
fn quoted_len(rest: &str, quote: char) -> Option<usize> {
    let mut chars = rest.char_indices().skip(1).peekable();
    while let Some((at, c)) = chars.next() {
        if quote == '"' && c == '\\' {
            chars.next();
            continue;
        }
        if c == quote {
            // `''` is a quote inside single quotes
            if quote == '\'' && chars.peek().is_some_and(|(_, next)| *next == '\'') {
                chars.next();
                continue;
            }
            return Some(at + c.len_utf8());
        }
    }
    return None;
}

/// A block scalar's lines, from the line its text starts at, `start`, up to its last line with text, and their indent
fn block_body(text: &str, start: usize) -> Option<(std::ops::Range<usize>, String)> {
    let body_start = text[..start].rfind('\n').map_or(0, |at| at + 1);
    let indent = &text[body_start..start];
    if indent.is_empty() || !indent.chars().all(|c| c == ' ') {
        return None;
    }
    let mut end = start;
    let mut at = body_start;
    for line in text[body_start..].split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        if !content.trim().is_empty() {
            if !content.starts_with(indent) {
                break;
            }
            end = at + content.len();
        }
        at += line.len();
    }
    return Some((body_start..end, indent.to_string()));
}

/// `expected` with the scalar renamed as `in_file` renames it in the text
fn expect(expected: &mut Value, scalar: &Scalar, value: &str) {
    let (last, parents) = match scalar.path.split_last() {
        Some(split) => split,
        None => return,
    };
    let mut node = expected;
    for seg in parents {
        node = match (seg, node) {
            (Seg::Key(key), Value::Object(map)) => match map.get_mut(key) {
                Some(next) => next,
                None => return,
            },
            (Seg::Index(i), Value::Array(items)) => match items.get_mut(*i) {
                Some(next) => next,
                None => return,
            },
            _ => return,
        };
    }
    match (last, node) {
        (Seg::Key(key), Value::Object(map)) if scalar.is_key => {
            if let Some(entry) = map.remove(key) {
                map.insert(value.to_string(), entry);
            }
        }
        (Seg::Key(key), Value::Object(map)) => {
            map.insert(key.clone(), Value::String(value.to_string()));
        }
        (Seg::Index(i), Value::Array(items)) => {
            if let Some(item) = items.get_mut(*i) {
                *item = Value::String(value.to_string());
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing;

    const PEOPLE: &str = "properties:\n  - name: Rating\n    type: number\n";
    const FILMS: &str = r#"properties:
  - name: Director
    type: relation
    database: People
    reverse: Directed
  - name: Director rating
    type: rollup
    relation: Director
    property: Rating
    function: average
  - name: Rating
    type: number
  - name: Score
    type: formula
    formula: prop( "Rating" ) * 2 + prop("Director").map(current.prop("Rating")).sum()
  - name: Poster
    type: files
views:
  - name: Best
    type: gallery
    preview: Poster
    filter:
      - any:
          - property: Rating
            at_least: 4
          - property: 'Director rating'
            at_least: 4
    group_by: Rating
    columns: [Rating, "Director rating"]
    wrap:
      - Rating
    widths:
      Rating: 120
    calculate:
      Rating: average
"#;

    /// `in_file` for the files of a workspace with People and Films, renaming `from` of `database`
    fn renamed(database: &str, from: &str, to: &str) -> (Option<String>, Option<String>) {
        let (dir, root) = testing::workspace();
        for (path, text) in [
            ("People/database.yaml", PEOPLE),
            ("Films/database.yaml", FILMS),
        ] {
            testing::write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        let schemas = Schemas::load(dir.path()).unwrap();
        let rename = |folder: &str, text: &str| {
            return in_file(text, folder, &schemas, database, from, to).unwrap();
        };
        return (rename("People", PEOPLE), rename("Films", FILMS));
    }

    #[test]
    fn a_rename_of_a_property_changes_what_its_database_names_it_in() {
        let (people, films) = renamed("Films", "Rating", "Stars");
        assert_eq!(people, None);
        let expected = FILMS
            .replace("  - name: Rating\n", "  - name: Stars\n")
            .replace("prop( \"Rating\" ) * 2", "prop( \"Stars\" ) * 2")
            .replace("- property: Rating\n", "- property: Stars\n")
            .replace("group_by: Rating", "group_by: Stars")
            .replace("columns: [Rating,", "columns: [Stars,")
            .replace("      - Rating\n", "      - Stars\n")
            .replace("      Rating: 120", "      Stars: 120")
            .replace("      Rating: average", "      Stars: average");
        // The rollup reads People's Rating, and the related row's prop("Rating") is People's too
        assert!(expected.contains("    property: Rating\n    function: average"));
        assert!(expected.contains("current.prop(\"Rating\")"));
        assert_eq!(films.as_deref(), Some(expected.as_str()));
    }

    #[test]
    fn a_rename_of_a_related_databases_property_changes_the_rollups_and_formulas_reading_it() {
        let (people, films) = renamed("People", "Rating", "Stars");
        assert_eq!(
            people.as_deref(),
            Some(PEOPLE.replace("Rating", "Stars").as_str())
        );
        let expected = FILMS
            .replace(
                "    property: Rating\n    function",
                "    property: Stars\n    function",
            )
            .replace("current.prop(\"Rating\")", "current.prop(\"Stars\")");
        assert_eq!(films.as_deref(), Some(expected.as_str()));
    }

    #[test]
    fn a_rename_writes_the_rows_and_every_database_file_naming_it_as_one_op() {
        use crate::modules::pages::apply::{self, Author, Op};
        let (dir, root) = testing::workspace();
        for (path, text) in [
            ("People/database.yaml", PEOPLE),
            ("Films/database.yaml", FILMS),
            ("People/Ana.md", "---\nRating: 4\n---\n"),
            ("Films/Arrival.md", "---\nRating: 5\n---\n"),
        ] {
            testing::write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        let rename = |from: &str, to: &str| {
            let op = Op::RenameProperty {
                database: "People".into(),
                from: from.into(),
                to: to.into(),
            };
            return apply::apply_one(dir.path(), &Author::You, op);
        };

        assert!(rename("Rating", "Stars").is_ok());
        assert_eq!(testing::read(&dir, "People/Ana.md"), "---\nStars: 4\n---\n");
        assert_eq!(
            testing::read(&dir, "Films/Arrival.md"),
            "---\nRating: 5\n---\n"
        );
        assert!(testing::read(&dir, "Films/database.yaml").contains("    property: Stars\n"));
        // A name the database has, and one it doesn't
        assert!(rename("Stars", "Directed").is_err());
        assert!(rename("Rating", "Score").is_err());
    }

    #[test]
    fn a_rename_keeps_each_names_quotes_and_quotes_a_name_that_needs_them() {
        let (_, films) = renamed("Films", "Director rating", "Rating: director's");
        let films = films.unwrap();
        assert!(
            films.contains("  - name: \"Rating: director's\"\n"),
            "{films}"
        );
        assert!(
            films.contains("          - property: 'Rating: director''s'\n"),
            "{films}"
        );
        assert!(
            films.contains("columns: [Rating, \"Rating: director's\"]"),
            "{films}"
        );
    }

    #[test]
    fn a_rename_of_the_other_side_of_a_relation_changes_its_reverse() {
        let (people, films) = renamed("People", "Directed", "Films directed");
        assert_eq!(people, None);
        let expected = FILMS.replace("reverse: Directed", "reverse: Films directed");
        assert_eq!(films.as_deref(), Some(expected.as_str()));
    }

    #[test]
    fn a_formula_in_a_block_keeps_its_lines() {
        let text = "properties:\n  - name: Rating\n    type: number\n  - name: Twice\n    type: formula\n    formula: |\n      prop(\"Rating\")\n        * 2\n  - name: Note\n    type: text\n";
        let (dir, root) = testing::workspace();
        testing::write_text(root, "Films/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        let next = in_file(text, "Films", &schemas, "Films", "Rating", "Stars").unwrap();
        assert_eq!(next, Some(text.replace("Rating", "Stars")));
    }
}
