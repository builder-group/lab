//! A property's new name in every `database.yaml` that names it, for `Op::RenameProperty`:
//!
//! - in its own database: the property itself, or a relation's `reverse:` in another database when it is that other
//!   side; a rollup's `relation:`; the lists of `page:`; and its views' sorts, groups, filters, columns, wrapped
//!   columns, widths, calculations and a gallery's `preview:`
//! - in any database: a rollup's `property:` that reads it through its relation, and a formula's `prop("…")` that
//!   reads it, of the formula's own row or of a related row, such as `current.prop("…")` in `map`
//!
//! What a name refers to comes from the databases' relations, so a property of the same name in another database
//! stays as it is, and a related row whose database a formula doesn't say, such as one of either database, stays too.
//!
//! A file changes only the lines of the names it renames, each written in its own quotes, and the result must read
//! as the file read as YAML with those names renamed, so a file whose YAML can't be changed so is refused rather
//! than written wrong.

use super::formula::{self, Expr};
use super::scalars::{self, Scalar, Seg};
use super::schema::{Kind, RollupFunction, Schemas};
use kioku_format::title::TITLE_KEY;
use kioku_format::yaml;
use serde_json::Value;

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
    let edits: Vec<(Scalar, String)> = scalars::scalars(text)?
        .into_iter()
        .filter_map(|scalar| {
            let next = rename.of(&scalar)?;
            return Some((scalar, next));
        })
        .collect();
    if edits.is_empty() {
        return Ok(None);
    }
    return match scalars::rewrite(text, &doc, &edits)? {
        Some(out) => Ok(Some(out)),
        None => Err(format!(
            "{from} can't be renamed in {folder}/database.yaml line by line. Rename it there by hand."
        )),
    };
}

/// The properties of `folder`'s `database.yaml`, `doc` read as JSON, that read the property `name` of `database`:
/// a rollup reading it through its relation, a formula's `prop("…")` reading it, and in its own database a rollup
/// through it and a relation matching by it. These are what a rename renames, and what a removal leaves broken.
pub fn readers(
    doc: &Value,
    folder: &str,
    schemas: &Schemas,
    database: &str,
    name: &str,
) -> Vec<String> {
    let read = Rename {
        folder,
        schemas,
        database,
        from: name,
        to: name,
        doc,
    };
    let is_own = folder == database;
    let Some(properties) = doc["properties"].as_array() else {
        return Vec::new();
    };
    return properties
        .iter()
        .filter_map(|property| {
            let own = property["name"].as_str()?;
            if is_own && own == name {
                return None;
            }
            let is_own_name = |key: &str| is_own && property[key].as_str() == Some(name);
            let is_reader = match property["type"].as_str() {
                Some("rollup") => {
                    is_own_name("relation")
                        || (property["property"].as_str() == Some(name)
                            && read.rollup_target(property).as_deref() == Some(database))
                }
                Some("formula") => property["formula"]
                    .as_str()
                    .is_some_and(|source| read.formula(source).is_some()),
                _ => false,
            };
            return is_reader.then(|| own.to_string());
        })
        .collect();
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
                    // A rollup's relation is a property of the database declaring it
                    "name" | "relation" => is_own && names,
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
            [Seg::Key(top), Seg::Key(_), Seg::Index(_)] if top == "page" && is_own && names => {
                Some(self.to.to_string())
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

/// Whether a scalar under a view, at `path` from the view, names one of its database's properties, also in a page's
/// view block (`view_blocks`)
pub fn is_view_name(path: &[Seg], is_key: bool) -> bool {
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
        [Seg::Key(key)] => matches!(
            key.as_str(),
            "group_by" | "sub_group_by" | "date" | "end_date" | "preview"
        ),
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
        } if property == TITLE_KEY => rows_of(schemas, folder, relation),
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
const ROW_FUNCTIONS: [&str; 10] = [
    "first", "last", "at", "filter", "find", "sort", "reverse", "unique", "slice", "flat",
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
            Expr::Call(name, args) => match (name.as_str(), args.as_slice()) {
                ("if", [_, branches @ ..]) => self.common_rows(branches),
                // Conditions and values in turn, then the value when none holds
                ("ifs", args) => {
                    let values = args.chunks(2).map(|pair| &pair[pair.len() - 1]);
                    self.common_rows(values)
                }
                ("concat", lists) => self.common_rows(lists),
                ("map", [items, body]) => {
                    let item = self.rows(items);
                    self.current.push(item);
                    let rows = self.rows(body);
                    self.current.pop();
                    rows
                }
                _ => None,
            },
            Expr::List(items) => self.common_rows(items),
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

    /// The database of the rows that `exprs` are, one of which a formula takes, `None` unless all that can be rows are
    /// of one
    fn common_rows<'e>(&mut self, exprs: impl IntoIterator<Item = &'e Expr>) -> Option<String> {
        let mut common = None;
        for expr in exprs {
            // Such as the empty value of an `if` without rows
            let is_never_rows = match expr {
                Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) => true,
                Expr::List(items) => items.is_empty(),
                _ => false,
            };
            if is_never_rows {
                continue;
            }
            let rows = self.rows(expr)?;
            if *common.get_or_insert_with(|| rows.clone()) != rows {
                return None;
            }
        }
        return common;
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
page:
  order: [Poster, Rating]
  hide:
    - Rating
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
            .replace("[Poster, Rating]", "[Poster, Stars]")
            .replace("    - Rating\nviews", "    - Stars\nviews")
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

    /// A formula of Films with the property Rating of People renamed, Films' own Rating left as it is
    fn renamed_in_formula(formula: &str) -> String {
        let films = format!(
            "properties:\n  - name: Director\n    type: relation\n    database: People\n  - name: Sequel\n    type: relation\n    database: Films\n  - name: Rating\n    type: number\n  - name: Score\n    type: formula\n    formula: {formula}\n"
        );
        let (dir, root) = testing::workspace();
        for (path, text) in [
            ("People/database.yaml", PEOPLE),
            ("Films/database.yaml", &films),
        ] {
            testing::write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        let schemas = Schemas::load(dir.path()).unwrap();
        let next = in_file(&films, "Films", &schemas, "People", "Rating", "Stars").unwrap();
        let next = next.unwrap_or(films);
        return next.split("formula: ").last().unwrap().trim().to_string();
    }

    #[test]
    fn a_rename_follows_into_a_formula_wherever_its_related_rows_are_of_one_database() {
        for formula in [
            "if(prop(\"Rating\") > 3, prop(\"Director\").first(), prop(\"Director\").last()).prop(\"Rating\")",
            "(prop(\"Rating\") > 3 ? prop(\"Director\") : []).map(current.prop(\"Rating\"))",
            "ifs(prop(\"Rating\") > 3, prop(\"Director\").first(), \"\").prop(\"Rating\")",
            "concat(prop(\"Director\"), prop(\"Director\")).map(current.prop(\"Rating\"))",
            "[prop(\"Director\").first()].map(current.prop(\"Rating\"))",
            "prop(\"Sequel\").map(current.prop(\"Director\")).flat().map(current.prop(\"Rating\"))",
        ] {
            let quoted = format!("'{formula}'");
            let expected = quoted.replace(".prop(\"Rating\")", ".prop(\"Stars\")");
            assert_eq!(renamed_in_formula(&quoted), expected);
        }
    }

    #[test]
    fn a_rename_leaves_a_formula_whose_related_rows_may_be_of_either_database() {
        let formula = "'if(prop(\"Rating\") > 3, prop(\"Director\"), prop(\"Sequel\")).map(current.prop(\"Rating\"))'";
        assert_eq!(renamed_in_formula(formula), formula);
    }

    #[test]
    fn a_rename_writes_the_view_blocks_of_pages_and_templates_too() {
        use crate::modules::pages::apply::{self, Author, Op};
        let (dir, root) = testing::workspace();
        let block = "```kioku.view@1\nviews:\n  - name: Best\n    database: People\n    filter:\n      - property: Rating\n        at_least: 4\n    sort:\n      - property: Rating\n        direction: descending\n    group_by: Rating\n    columns: [Rating]\n    widths:\n      Rating: 120\n```\n";
        let pages = ["Best.md", "People/Ana.md", "People/_templates/Actor.md"];
        testing::write_text(root.clone(), "People/database.yaml".into(), PEOPLE.into()).unwrap();
        for path in pages {
            testing::write_text(root.clone(), path.into(), block.into()).unwrap();
        }
        let op = Op::RenameProperty {
            database: "People".into(),
            from: "Rating".into(),
            to: "Stars".into(),
        };
        apply::apply_one(dir.path(), &Author::You, op).unwrap();
        for path in pages {
            assert_eq!(testing::read(&dir, path), block.replace("Rating", "Stars"));
        }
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

    /// How a name is quoted is `kioku_format::yaml`'s; this checks that a rename writes through it
    #[test]
    fn a_rename_quotes_a_name_that_needs_it() {
        let (_, films) = renamed("Films", "Director rating", "Rating: director's");
        let films = films.unwrap();
        assert!(
            films.contains("  - name: \"Rating: director's\"\n"),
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
