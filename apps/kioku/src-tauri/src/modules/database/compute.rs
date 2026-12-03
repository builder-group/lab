//! Values the index works out at query time: relations and their reverse sides, rollups, formulas and
//! created and edited times. Nothing here is written to files.
//!
//! A database's rows load once per query into a `Table`, and every computed value is cached per row, so
//! a rollup over 10,000 rows reads each related row once. Computing a property that is already being
//! computed means the schema has a cycle, which becomes an error value instead of endless recursion.

use crate::environment::git;
use crate::modules::database::dates::{self, DateValue};
use crate::modules::database::formula::{self, Context, Val};
use crate::modules::database::property_types::CalculationFunction;
use crate::modules::database::schema::{Kind, RollupFunction, Schemas};
use chrono::{NaiveDate, NaiveDateTime};
use kioku_format::links as format_links;
use kioku_format::names::{fold, name_of};
use rusqlite::{params, Connection};
use serde_json::{Map, Value};
use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::rc::Rc;

pub struct Table {
    pub rows: Vec<TableRow>,
    /// Rows by title, as names compare
    by_key: HashMap<String, Vec<usize>>,
    /// Rows by file name without `.md`, as names compare
    by_name: HashMap<String, Vec<usize>>,
    pub by_path: HashMap<String, usize>,
}

pub struct TableRow {
    pub id: i64,
    pub path: String,
    pub title: String,
    /// The title as names compare, which links match and reverse lists sort by
    key: String,
    /// Frontmatter as JSON, parsed on first use: a query showing 100 of 10,000 rows reads only those
    json: String,
    parsed: OnceCell<Map<String, Value>>,
    /// File modification time in nanoseconds
    modified: i64,
}

impl TableRow {
    pub fn properties(&self) -> &Map<String, Value> {
        return self
            .parsed
            .get_or_init(|| serde_json::from_str(&self.json).unwrap_or_default());
    }
}

impl Table {
    /// The row a relation's link names within this database, as `kioku_format::links::resolve_row` reads it. The
    /// cell shows a link that names no row by its text, and filters match it that way, see `query.rs`.
    pub fn resolve(&self, target: &str) -> Option<usize> {
        return format_links::resolve_row(self, target);
    }
}

impl format_links::Rows for Table {
    type Row = usize;

    fn named(&self, name: &str) -> Vec<usize> {
        return self.by_name.get(&fold(name)).cloned().unwrap_or_default();
    }

    fn path<'a>(&'a self, row: &'a usize) -> &'a str {
        return &self.rows[*row].path;
    }

    fn titled(&self, title: &str) -> Option<usize> {
        return self.by_key.get(&fold(title))?.first().copied();
    }
}

/// Related rows per row of a relation, and the database they are in
#[derive(Clone)]
struct Related {
    folder: String,
    rows: Rc<Vec<Vec<usize>>>,
}

pub struct Engine<'a> {
    conn: &'a Connection,
    root: &'a Path,
    schemas: &'a Schemas,
    now: NaiveDateTime,
    tables: HashMap<String, Rc<Table>>,
    values: HashMap<(String, String), Vec<Option<Val>>>,
    related: HashMap<(String, String), Related>,
    computing: HashSet<(String, String)>,
    git_times: HashMap<String, Rc<GitTimes>>,
}

impl<'a> Engine<'a> {
    pub fn new(
        conn: &'a Connection,
        root: &'a Path,
        schemas: &'a Schemas,
        now: NaiveDateTime,
    ) -> Engine<'a> {
        return Engine {
            conn,
            root,
            schemas,
            now,
            tables: HashMap::new(),
            values: HashMap::new(),
            related: HashMap::new(),
            computing: HashSet::new(),
            git_times: HashMap::new(),
        };
    }

    pub fn table(&mut self, folder: &str) -> Result<Rc<Table>, String> {
        if let Some(table) = self.tables.get(folder) {
            return Ok(table.clone());
        }
        let mut statement = self
            .conn
            .prepare_cached(
                // Unsorted: sorting by the `fold` collation would fold titles on every comparison
                "SELECT id, path, title, properties, modified FROM pages WHERE folder = ?1",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map(params![folder], |r| {
                return Ok(TableRow {
                    id: r.get(0)?,
                    path: r.get(1)?,
                    key: fold(&r.get::<_, String>(2)?),
                    title: r.get(2)?,
                    json: r.get(3)?,
                    parsed: OnceCell::new(),
                    modified: r.get(4)?,
                });
            })
            .map_err(sql)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(sql)?;
        let mut by_key: HashMap<String, Vec<usize>> = HashMap::new();
        let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();
        let mut by_path = HashMap::new();
        for (i, row) in rows.iter().enumerate() {
            by_key.entry(row.key.clone()).or_default().push(i);
            by_name
                .entry(fold(kioku_format::names::stem_of(&row.path)))
                .or_default()
                .push(i);
            by_path.insert(row.path.clone(), i);
        }
        let table = Rc::new(Table {
            rows,
            by_key,
            by_name,
            by_path,
        });
        self.tables.insert(folder.to_string(), table.clone());
        return Ok(table);
    }

    /// A property's value for one row, computing it when the schema says so
    pub fn value(&mut self, folder: &str, row: usize, name: &str) -> Result<Val, String> {
        let table = self.table(folder)?;
        let Some(page) = table.rows.get(row) else {
            return Ok(Val::Empty);
        };
        let kind = self
            .schemas
            .get(folder)
            .and_then(|s| s.property(name))
            .map(|p| p.kind.clone());
        let kind = match kind {
            Some(kind) if kind.is_computed() => kind,
            None if name == "Name" => return Ok(Val::Text(page.title.clone())),
            other => return Ok(stored(other.as_ref(), page.properties().get(name))),
        };
        let key = (folder.to_string(), name.to_string());
        if let Some(Some(value)) = self.values.get(&key).and_then(|v| v.get(row)) {
            return Ok(value.clone());
        }
        if !self.computing.insert(key.clone()) {
            return Ok(Val::Error(format!("{name} depends on itself")));
        }
        let result = self.compute(folder, row, name, &kind);
        self.computing.remove(&key);
        let value = result?;
        let cache = self
            .values
            .entry(key)
            .or_insert_with(|| vec![None; table.rows.len()]);
        cache[row] = Some(value.clone());
        return Ok(value);
    }

    fn compute(
        &mut self,
        folder: &str,
        row: usize,
        name: &str,
        kind: &Kind,
    ) -> Result<Val, String> {
        return match kind {
            Kind::Created | Kind::Edited => {
                let table = self.table(folder)?;
                let page = &table.rows[row];
                let times = self.git_times(folder)?;
                let seconds = match (times.commits.get(&page.path), kind) {
                    // A page with changes since its last version was edited when its file was
                    (Some(_), Kind::Edited) if times.dirty.contains(&page.path) => {
                        page.modified / 1_000_000_000
                    }
                    (Some((_, last)), Kind::Edited) => *last,
                    (Some((first, _)), _) => *first,
                    (None, _) => page.modified / 1_000_000_000,
                };
                Ok(dates::from_unix(seconds)
                    .map(Val::Date)
                    .unwrap_or(Val::Empty))
            }
            Kind::Relation {
                match_date: None,
                database,
                ..
            } => {
                // Unresolved links still show, by their text, so a typo isn't silently hidden
                let table = self.table(folder)?;
                let target = self.table(database)?;
                let targets = format_links::in_value(
                    table.rows[row]
                        .properties()
                        .get(name)
                        .unwrap_or(&Value::Null),
                );
                Ok(Val::List(
                    targets
                        .iter()
                        .map(|t| match target.resolve(t) {
                            Some(j) => page_val(&target.rows[j]),
                            None => Val::Page {
                                path: String::new(),
                                title: name_of(t).to_string(),
                            },
                        })
                        .collect(),
                ))
            }
            Kind::Relation { .. } | Kind::Reverse { .. } => {
                let related = self.related(folder, name)?;
                let target = self.table(&related.folder)?;
                Ok(Val::List(
                    related.rows[row]
                        .iter()
                        .map(|&j| page_val(&target.rows[j]))
                        .collect(),
                ))
            }
            Kind::Rollup {
                relation,
                property,
                function,
            } => {
                let related = self.related(folder, relation)?;
                // The title of related rows reads as the pages themselves, so `show` lists them as links
                let is_title = property == "Name"
                    && self
                        .schemas
                        .get(&related.folder)
                        .and_then(|s| s.property(property))
                        .is_none();
                let target = self.table(&related.folder)?;
                let mut values = Vec::new();
                for &j in related.rows[row].iter() {
                    if is_title {
                        values.push(page_val(&target.rows[j]));
                        continue;
                    }
                    let value = self.value(&related.folder, j, property)?;
                    if let Val::Error(message) = value {
                        return Ok(Val::Error(message));
                    }
                    values.push(value);
                }
                Ok(rollup(*function, values))
            }
            Kind::Formula(Ok(expr)) => {
                let mut ctx = RowContext {
                    engine: self,
                    folder,
                    row,
                    failure: None,
                };
                let value = formula::eval(expr, &mut ctx);
                match ctx.failure {
                    Some(error) => Err(error),
                    None => Ok(value),
                }
            }
            Kind::Formula(Err(message)) => Ok(Val::Error(message.clone())),
            _ => Ok(Val::Empty),
        };
    }

    /// Rows each row links to through a relation, its reverse side or a date match
    fn related(&mut self, folder: &str, name: &str) -> Result<Related, String> {
        let key = (folder.to_string(), name.to_string());
        if let Some(related) = self.related.get(&key) {
            return Ok(related.clone());
        }
        let kind = self
            .schemas
            .get(folder)
            .and_then(|s| s.property(name))
            .map(|p| p.kind.clone());
        let table = self.table(folder)?;
        let related = match kind {
            Some(Kind::Relation {
                database,
                match_date: None,
                ..
            }) => {
                let target = self.table(&database)?;
                let rows = table
                    .rows
                    .iter()
                    .map(|page| {
                        let mut out: Vec<usize> = Vec::new();
                        for t in format_links::in_value(
                            page.properties().get(name).unwrap_or(&Value::Null),
                        ) {
                            if let Some(j) = target.resolve(&t).filter(|j| !out.contains(j)) {
                                out.push(j);
                            }
                        }
                        return out;
                    })
                    .collect();
                Related {
                    folder: database,
                    rows: Rc::new(rows),
                }
            }
            Some(Kind::Relation {
                database,
                match_date: Some(date_property),
                ..
            }) => {
                let target = self.table(&database)?;
                let periods = self.periods(&database, &target);
                let rows = table
                    .rows
                    .iter()
                    .map(|page| {
                        let Some(date) = page
                            .properties()
                            .get(&date_property)
                            .and_then(dates::from_json)
                        else {
                            return vec![];
                        };
                        let day = date.start.date();
                        return periods
                            .iter()
                            .filter(|(start, end, _)| *start <= day && day <= *end)
                            .map(|(_, _, j)| *j)
                            .collect();
                    })
                    .collect();
                Related {
                    folder: database,
                    rows: Rc::new(rows),
                }
            }
            Some(Kind::Reverse { database, relation }) => {
                let forward = self.related(&database, &relation)?;
                let source = self.table(&database)?;
                let mut rows = vec![Vec::new(); table.rows.len()];
                if forward.folder == folder {
                    for (s, targets) in forward.rows.iter().enumerate() {
                        for &t in targets {
                            rows[t].push(s);
                        }
                    }
                }
                for list in &mut rows {
                    list.sort_by(|&a, &b| {
                        let (a, b) = (&source.rows[a], &source.rows[b]);
                        return a.key.cmp(&b.key).then_with(|| a.path.cmp(&b.path));
                    });
                }
                Related {
                    folder: database,
                    rows: Rc::new(rows),
                }
            }
            _ => Related {
                folder: folder.to_string(),
                rows: Rc::new(vec![Vec::new(); table.rows.len()]),
            },
        };
        self.related.insert(key, related.clone());
        return Ok(related);
    }

    /// The days each row of a date-matched database covers: its period title, such as `2026-W48`,
    /// or else its first date property
    fn periods(&self, folder: &str, table: &Table) -> Vec<(NaiveDate, NaiveDate, usize)> {
        let date_property = self.schemas.get(folder).and_then(|s| {
            return s
                .properties
                .iter()
                .find(|p| matches!(p.kind, Kind::Date))
                .map(|p| p.name.clone());
        });
        return table
            .rows
            .iter()
            .enumerate()
            .filter_map(|(j, page)| {
                let (start, end) = dates::period(&page.title).or_else(|| {
                    let value = page.properties().get(date_property.as_ref()?)?;
                    return Some(dates::from_json(value)?.days());
                })?;
                return Some((start, end, j));
            })
            .collect();
    }

    fn git_times(&mut self, folder: &str) -> Result<Rc<GitTimes>, String> {
        if let Some(times) = self.git_times.get(folder) {
            return Ok(times.clone());
        }
        let times = Rc::new(GitTimes::load(self.root, folder));
        self.git_times.insert(folder.to_string(), times.clone());
        return Ok(times);
    }

    /// Computed values of every row in `folder` into `temp.computed`, so SQL can filter and sort by them
    pub fn materialize(&mut self, folder: &str, names: &[String]) -> Result<(), String> {
        let table = self.table(folder)?;
        self.conn
            .execute_batch(
                "CREATE TEMP TABLE IF NOT EXISTS computed (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
                 DELETE FROM temp.computed;",
            )
            .map_err(sql)?;
        let tx = self.conn.unchecked_transaction().map_err(sql)?;
        {
            let mut insert = tx
                .prepare_cached("INSERT INTO temp.computed (id, data) VALUES (?1, ?2)")
                .map_err(sql)?;
            for (i, page) in table.rows.iter().enumerate() {
                let mut data = Map::new();
                for name in names {
                    data.insert(name.clone(), self.value(folder, i, name)?.to_sql_json());
                }
                insert
                    .execute(params![page.id, Value::Object(data).to_string()])
                    .map_err(sql)?;
            }
        }
        return tx.commit().map_err(sql);
    }

    /// Each row's pages of the relations in `names`, their titles in order as one text, into `temp.titles`, so a sort
    /// compares a relation's whole list as Notion does: a row linking only Craft before one linking Craft and Garden.
    /// The titles are the ones its cell shows, a link naming no row by its text; the unit separator between them sorts
    /// before any letter, and a row without pages has none.
    pub fn materialize_titles(&mut self, folder: &str, names: &[String]) -> Result<(), String> {
        let table = self.table(folder)?;
        self.conn
            .execute_batch(
                "CREATE TEMP TABLE IF NOT EXISTS titles
                     (id INTEGER NOT NULL, property TEXT NOT NULL, titles TEXT NOT NULL, PRIMARY KEY (id, property));
                 DELETE FROM temp.titles;",
            )
            .map_err(sql)?;
        let tx = self.conn.unchecked_transaction().map_err(sql)?;
        {
            let mut insert = tx
                .prepare_cached(
                    "INSERT INTO temp.titles (id, property, titles) VALUES (?1, ?2, ?3)",
                )
                .map_err(sql)?;
            for (i, page) in table.rows.iter().enumerate() {
                for name in names {
                    let Val::List(items) = self.value(folder, i, name)? else {
                        continue;
                    };
                    let titles: Vec<&str> = items
                        .iter()
                        .filter_map(|item| match item {
                            Val::Page { title, .. } => Some(title.as_str()),
                            _ => None,
                        })
                        .collect();
                    if !titles.is_empty() {
                        insert
                            .execute(params![page.id, name, titles.join("\u{1f}")])
                            .map_err(sql)?;
                    }
                }
            }
        }
        return tx.commit().map_err(sql);
    }

    /// Every computed property of one row, as the app shows them
    pub fn display(&mut self, folder: &str, path: &str) -> Result<Map<String, Value>, String> {
        let table = self.table(folder)?;
        let mut out = Map::new();
        let Some(&row) = table.by_path.get(path) else {
            return Ok(out);
        };
        let names: Vec<String> = self
            .schemas
            .get(folder)
            .map(|s| {
                return s
                    .properties
                    .iter()
                    .filter(|p| p.kind.is_computed())
                    .map(|p| p.name.clone())
                    .collect();
            })
            .unwrap_or_default();
        for name in names {
            out.insert(name.clone(), self.value(folder, row, &name)?.to_json());
        }
        return Ok(out);
    }
}

struct RowContext<'e, 'a> {
    engine: &'e mut Engine<'a>,
    folder: &'e str,
    row: usize,
    failure: Option<String>,
}

impl Context for RowContext<'_, '_> {
    fn prop(&mut self, name: &str) -> Val {
        return match self.engine.value(self.folder, self.row, name) {
            Ok(value) => value,
            Err(error) => {
                self.failure = Some(error.clone());
                Val::Error(error)
            }
        };
    }

    fn page_prop(&mut self, path: &str, name: &str) -> Val {
        // A row's database is the folder it sits in
        let folder = path.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
        let row = match self.engine.table(folder) {
            Ok(table) => table.by_path.get(path).copied(),
            Err(error) => return Val::Error(error),
        };
        let Some(row) = row else {
            return Val::Empty;
        };
        return match self.engine.value(folder, row, name) {
            Ok(value) => value,
            Err(error) => {
                self.failure = Some(error.clone());
                Val::Error(error)
            }
        };
    }

    fn now(&self) -> NaiveDateTime {
        return self.engine.now;
    }
}

fn page_val(page: &TableRow) -> Val {
    return Val::Page {
        path: page.path.clone(),
        title: page.title.clone(),
    };
}

/// A frontmatter value as the property type reads it
pub fn stored(kind: Option<&Kind>, value: Option<&Value>) -> Val {
    let value = value.unwrap_or(&Value::Null);
    return match (kind, value) {
        (Some(Kind::Checkbox), Value::Bool(b)) => Val::Bool(*b),
        (Some(Kind::Checkbox), _) => Val::Bool(false),
        (Some(Kind::Date), v) => dates::from_json(v)
            .map(Val::Date)
            .unwrap_or_else(|| generic(v)),
        (Some(Kind::Number), Value::String(s)) => s
            .trim()
            .parse()
            .map(Val::Number)
            .unwrap_or_else(|_| generic(value)),
        (Some(Kind::MultiSelect(_) | Kind::Files), Value::String(s)) => {
            Val::List(vec![Val::Text(s.clone())])
        }
        _ => generic(value),
    };
}

fn generic(value: &Value) -> Val {
    return match value {
        Value::Null => Val::Empty,
        Value::Bool(b) => Val::Bool(*b),
        Value::Number(n) => n.as_f64().map(Val::Number).unwrap_or(Val::Empty),
        Value::String(s) => Val::Text(s.clone()),
        Value::Array(items) => Val::List(items.iter().map(generic).collect()),
        Value::Object(_) => dates::from_json(value)
            .map(Val::Date)
            .unwrap_or(Val::Text(value.to_string())),
    };
}

/// A view's calculation over the values of its matching rows, one per row, Notion's Calculate
/// (`CalculationFunction`), worked out as a rollup's. `None` for a function it doesn't know.
pub fn calculate(function: &str, values: &[Value]) -> Option<Value> {
    let function = CalculationFunction::parse(function)?;
    let values: Vec<Val> = values.iter().map(generic).collect();
    let empty = values.iter().filter(|v| v.is_empty()).count();
    let result = match function {
        CalculationFunction::Empty => Val::Number(empty as f64),
        CalculationFunction::NotEmpty => Val::Number((values.len() - empty) as f64),
        // The others are a rollup's functions of the same name
        other => rollup(RollupFunction::parse(other.name()), values),
    };
    return Some(result.to_json());
}

fn rollup(function: RollupFunction, values: Vec<Val>) -> Val {
    let count = values.len();
    let flat: Vec<Val> = values
        .into_iter()
        .flat_map(|v| match v {
            Val::List(items) => items,
            other => vec![other],
        })
        .filter(|v| !v.is_empty())
        .collect();
    let numbers: Vec<f64> = flat
        .iter()
        .filter_map(|v| match v {
            Val::Number(n) => Some(*n),
            _ => None,
        })
        .collect();
    let dates: Vec<DateValue> = flat
        .iter()
        .filter_map(|v| match v {
            Val::Date(d) => Some(*d),
            _ => None,
        })
        .collect();
    let checked = flat.iter().filter(|v| **v == Val::Bool(true)).count();
    return match function {
        RollupFunction::Count => Val::Number(count as f64),
        RollupFunction::CountValues => Val::Number(flat.len() as f64),
        RollupFunction::Sum => Val::Number(numbers.iter().sum()),
        RollupFunction::Average if numbers.is_empty() => Val::Empty,
        RollupFunction::Average => Val::Number(numbers.iter().sum::<f64>() / numbers.len() as f64),
        RollupFunction::Min | RollupFunction::Max if !dates.is_empty() => {
            let pick = dates.into_iter().reduce(|a, b| {
                let a_first = a.start <= b.start;
                return if a_first == (function == RollupFunction::Min) {
                    a
                } else {
                    b
                };
            });
            pick.map(Val::Date).unwrap_or(Val::Empty)
        }
        RollupFunction::Min => numbers
            .into_iter()
            .reduce(f64::min)
            .map(Val::Number)
            .unwrap_or(Val::Empty),
        RollupFunction::Max => numbers
            .into_iter()
            .reduce(f64::max)
            .map(Val::Number)
            .unwrap_or(Val::Empty),
        RollupFunction::Checked => Val::Number(checked as f64),
        RollupFunction::Unchecked => Val::Number(count.saturating_sub(checked) as f64),
        RollupFunction::PercentChecked if count == 0 => Val::Empty,
        RollupFunction::PercentChecked => Val::Number(checked as f64 / count as f64),
        RollupFunction::Show => Val::List(flat),
    };
}

/// First and last version time of each file in a folder, and the files changed since their last version
struct GitTimes {
    commits: HashMap<String, (i64, i64)>,
    dirty: HashSet<String>,
}

impl GitTimes {
    /// Without git or versions every time comes from the files
    fn load(root: &Path, folder: &str) -> GitTimes {
        let mut commits: HashMap<String, (i64, i64)> = HashMap::new();
        let args = [
            "-c",
            "core.quotePath=false",
            "log",
            "--format=@%ct",
            "--name-only",
            "--relative",
            "--",
            folder,
        ];
        let log = if git::has_commits(root) {
            git::run_ok(root, &args).unwrap_or_default()
        } else {
            String::new()
        };
        let mut time = 0;
        // Newest first, so the first time seen is the last edit and the last one the creation
        for line in log.lines() {
            if let Some(seconds) = line.strip_prefix('@') {
                time = seconds.parse().unwrap_or(0);
            } else if !line.is_empty() {
                commits
                    .entry(line.to_string())
                    .and_modify(|(first, _)| *first = time)
                    .or_insert((time, time));
            }
        }
        let dirty = git::status(root)
            .map(|entries| entries.into_iter().map(|e| e.path).collect())
            .unwrap_or_default();
        return GitTimes { commits, dirty };
    }
}

fn sql(error: rusqlite::Error) -> String {
    return format!("Index: {error}");
}
