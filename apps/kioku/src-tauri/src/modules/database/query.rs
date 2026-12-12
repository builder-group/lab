//! Database queries: a `RowQuery` of filters, sorts and groups in, a `RowPage` of rows out, run in SQL over the
//! index, with computed properties worked out by `compute.rs`. Computed properties that a filter, sort or group
//! reads are worked out for every row first, into `temp.computed`; the others only for the rows returned.

use crate::common::timing::lap;
use crate::modules::database::compute::{self, Engine};
use crate::modules::database::dates;
use crate::modules::database::formula::number_json;
use crate::modules::database::schema::{Kind, RollupFunction, Schema, Schemas, StatusGroup};
use crate::modules::index::{self, created, sql};
use chrono::{Local, NaiveDate};
pub use kioku_format::database::SortDirection;
use kioku_format::names::{fold, stem_of};
use kioku_format::title::{Days, TITLE_KEY};
use kioku_format::views::THIS_PAGE;
use rusqlite::types::{ToSql, ValueRef};
use rusqlite::{params, params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowQuery {
    /// The database folder; its rows are the pages directly inside it
    pub folder: String,
    /// Only the row in this file, such as a row page's own: by its path, since titles can repeat and a slugged
    /// file's name isn't its title
    #[serde(default)]
    #[specta(optional)]
    pub path: Option<String>,
    /// Rows must match every item
    #[serde(default)]
    pub filters: Vec<FilterNode>,
    #[serde(default)]
    pub sorts: Vec<Sort>,
    #[serde(default)]
    pub group_by: Option<GroupBy>,
    /// Groups inside each group, Notion's Sub-group: rows order by their group, then their sub-group. Read only with
    /// `group_by`.
    #[serde(default)]
    #[specta(optional)]
    pub sub_group_by: Option<GroupBy>,
    /// Rows' file names in a view's dragged order, `order:` in database.yaml: these rows come first in each group, in this
    /// order, and the rest after them. Sorts come before it.
    #[serde(default)]
    pub order: Option<Vec<String>>,
    /// Rows skipped before the first returned, so a long table can fetch only the rows in view
    #[serde(default)]
    pub offset: u32,
    pub limit: u32,
    /// The page showing the view, which a relation filter `contains: $this` means
    #[serde(default)]
    pub this: Option<String>,
    /// `YYYY-MM-DD` in the person's time zone, for relative dates; the computer's date when missing
    #[serde(default)]
    pub today: Option<String>,
    /// Words each row must have, at the start of a word of its title, property values, headings or text, as
    /// Notion's search in a view finds rows; never saved in the view
    #[serde(default)]
    pub search: Option<String>,
    /// Calculations over every matching row, not only those returned, for a table's foot
    #[serde(default)]
    pub calculate: Vec<Calculation>,
}

/// One calculation of a view's foot: `function` over `property`, `None` for the title
#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Calculation {
    pub property: Option<String>,
    pub function: String,
}

/// A calculation's result, `null` when there is nothing to work it out from, such as an average of no numbers
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Total {
    pub property: Option<String>,
    pub function: String,
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(untagged)]
pub enum FilterNode {
    Any { any: Vec<FilterNode> },
    All { all: Vec<FilterNode> },
    Condition(Filter),
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    pub op: FilterOp,
    #[serde(default)]
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FilterOp {
    /// Equal; with a list of values, equal to any of them
    Is,
    /// Not equal; with a list of values, equal to none of them
    IsNot,
    /// Text contains, or a list has the value as an item; with a list of values, any of them
    Contains,
    /// The opposite of `Contains`, keeping empty rows like Notion
    DoesNotContain,
    StartsWith,
    EndsWith,
    /// Greater than; for dates, after the day
    Above,
    Below,
    /// For dates: on the day or after it, and on the day or before it
    OnOrAfter,
    OnOrBefore,
    IsEmpty,
    IsNotEmpty,
    /// A status group: `todo`, `doing` or `done`
    InGroup,
    /// A relative date such as `this_week`
    Within,
    /// Dates from a day to a day, both included: `{ start, end }`
    Between,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Sort {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GroupBy {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    #[serde(default)]
    pub hide_empty: bool,
    /// Groups by their text, A to Z or Z to A, instead of in option order
    #[serde(default)]
    #[specta(optional)]
    pub sort: Option<SortDirection>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowPage {
    /// Rows matching the filters, of which `rows` holds `limit` from `offset` on
    pub matching: u32,
    /// The query's `offset`: the position of the first row in `rows` among all matching
    pub offset: u32,
    /// Rows in the database before filtering
    pub total: u32,
    /// Rows in group order when the query groups, then in sort order
    pub rows: Vec<Row>,
    /// Groups in option order with their matching rows, when the query groups, each with its sub-groups when it
    /// sub-groups
    pub groups: Option<Vec<RowGroup>>,
    /// Every sub-group across the groups, in order with their matching rows, when the query sub-groups: a board's rows
    /// across its columns
    #[specta(optional)]
    pub sub_groups: Option<Vec<RowGroup>>,
    /// Properties other databases add to this one with `reverse:`
    pub reverse: Vec<String>,
    /// The databases the answer read, by folder: this one, and those its relations, reverse sides and rollups read.
    /// A change below none of them leaves the answer as it is, so the window queries again only on one that is.
    pub reads: Vec<String>,
    /// Whether the answer holds created or edited times, which a version changes without a file changing
    pub reads_versions: bool,
    /// The query's calculations, in its order
    pub totals: Vec<Total>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub path: String,
    pub title: String,
    /// Frontmatter values, with relations as `{ path, title }` lists and computed values added
    #[specta(type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub properties: Value,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowGroup {
    /// The group's value, `null` for rows without one
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
    /// How a relation's group shows, whose value is the link of its page: by that page's title; and a text's that
    /// holds mentions or links: in words. `None` for other groups, which show their value.
    pub title: Option<String>,
    pub count: u32,
    /// Its sub-groups in order, of which the group's rows come group after group, when the query sub-groups
    #[specta(optional)]
    pub groups: Option<Vec<RowGroup>>,
}

/// The order of rows nothing else orders, in every layout: after a view's groups, sorts and dragged order, rows go in
/// the order they were made in, as Notion's do, by `created:` or else the version that added them
/// (`index::created::MADE_AT`), then by title and path, so the order never jumps between queries
fn unsorted_order() -> [String; 3] {
    return [
        format!("coalesce({}, 9223372036854775807)", created::MADE_AT),
        "pages.title COLLATE fold".to_string(),
        "pages.path".to_string(),
    ];
}

/// Rows of a database, filtered, sorted and grouped in SQL so only the rows shown leave the index, read through one of
/// the index's read connections, see `index::read`
pub fn rows(root: &Path, query: &RowQuery) -> Result<RowPage, String> {
    let mut pages = rows_many(root, std::slice::from_ref(query))?;
    return Ok(pages.remove(0));
}

/// The pages of several queries at once, each as `rows` answers it, see `windows_of`
pub fn rows_many(root: &Path, queries: &[RowQuery]) -> Result<Vec<RowPage>, String> {
    let loading = lap("query: schemas");
    let schemas = Schemas::load(root)?;
    let reads = read_folders(&schemas, queries);
    drop(loading);
    return index::read(root, index::Scope::Folders(&reads), |conn| {
        return windows_of(conn, root, &schemas, queries);
    });
}

/// `rows` on `conn`, which the query brings up to date first, for tests that hold a connection of their own
#[cfg(test)]
pub fn query_rows(conn: &mut Connection, root: &Path, query: &RowQuery) -> Result<RowPage, String> {
    let mut pages = query_rows_many(conn, root, std::slice::from_ref(query))?;
    return Ok(pages.remove(0));
}

/// `rows_many` on `conn`, see `query_rows`
#[cfg(test)]
pub fn query_rows_many(
    conn: &mut Connection,
    root: &Path,
    queries: &[RowQuery],
) -> Result<Vec<RowPage>, String> {
    let schemas = Schemas::load(root)?;
    for folder in read_folders(&schemas, queries) {
        index::refresh(conn, root, Some(&folder))?;
    }
    return windows_of(conn, root, &schemas, queries);
}

/// A row as a drop in its view places it, see `placing`
#[derive(Debug, Clone, PartialEq)]
pub struct Placed {
    /// Its file name without `.md`
    pub name: String,
    /// The values of the group and sub-group it shows in, `null` without one. A row in several groups shows in each.
    pub group: Value,
    pub sub: Value,
    /// Rows with the same number are in one group and tie on every sort, so only the view's `order` orders them
    pub tie: i64,
    /// Where the row goes among rows nothing else orders, see `unsorted_order`
    pub fallback: i64,
}

/// The rows a view shows, as `placing` reads them, and the file names of every row of its database
#[derive(Debug, Clone, Default)]
pub struct Placing {
    /// In the order the view shows them, a row once in each group it is in
    pub rows: Vec<Placed>,
    pub names: Vec<String>,
}

/// The rows of `query`'s view as a drop places them: every one its filters match, without a search or a window
pub fn placing(root: &Path, query: &RowQuery) -> Result<Placing, String> {
    let schemas = Schemas::load(root)?;
    let reads = read_folders(&schemas, std::slice::from_ref(query));
    return index::read(root, index::Scope::Folders(&reads), |conn| {
        return placing_on(conn, root, &schemas, query);
    });
}

/// `placing` on `conn`, see `query_rows`
#[cfg(test)]
pub fn query_placing(
    conn: &mut Connection,
    root: &Path,
    query: &RowQuery,
) -> Result<Placing, String> {
    let schemas = Schemas::load(root)?;
    for folder in read_folders(&schemas, std::slice::from_ref(query)) {
        index::refresh(conn, root, Some(&folder))?;
    }
    return placing_on(conn, root, &schemas, query);
}

fn placing_on(
    conn: &Connection,
    root: &Path,
    schemas: &Schemas,
    query: &RowQuery,
) -> Result<Placing, String> {
    let query = RowQuery {
        search: None,
        calculate: Vec::new(),
        offset: 0,
        limit: 0,
        ..query.clone()
    };
    let schema = schemas.get(&query.folder).cloned().unwrap_or_default();
    let now = Local::now().naive_local();
    let today = query
        .today
        .as_deref()
        .and_then(|t| NaiveDate::parse_from_str(t, "%Y-%m-%d").ok())
        .unwrap_or(now.date());
    let mut engine = Engine::new(conn, root, schemas, now);
    let Ordered {
        where_clause,
        args,
        grouped,
        group,
        sub,
        ties,
        order,
        ..
    } = ordered(conn, &mut engine, &schema, schemas, &query, today)?;
    let key_of = |key: &Option<(&GroupBy, GroupKey)>| {
        return key
            .as_ref()
            .map_or_else(|| "NULL".to_string(), |(_, k)| k.key.clone());
    };
    // The terms of the groups and sorts rank the rows they tie the same, as the view's ORDER BY compares them
    let tie = if ties == 0 {
        "0".to_string()
    } else {
        format!("dense_rank() OVER (ORDER BY {})", order[..ties].join(", "))
    };
    let fallback = format!(
        "dense_rank() OVER (ORDER BY {})",
        unsorted_order().join(", ")
    );
    let mut statement = conn
        .prepare(&format!(
            "SELECT pages.path, {}, {}, {tie}, {fallback} FROM {grouped} WHERE {where_clause}
             ORDER BY {}",
            key_of(&group),
            key_of(&sub),
            order.join(", ")
        ))
        .map_err(sql)?;
    let rows = statement
        .query_map(params_from_iter(args.iter()), |r| {
            let path: String = r.get(0)?;
            return Ok(Placed {
                name: stem_of(&path).to_string(),
                group: sql_json(r.get_ref(1)?),
                sub: sql_json(r.get_ref(2)?),
                tie: r.get(3)?,
                fallback: r.get(4)?,
            });
        })
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    let names = conn
        .prepare_cached("SELECT path FROM pages WHERE folder = ?1")
        .and_then(|mut s| {
            return s
                .query_map(params![query.folder], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>();
        })
        .map_err(sql)?
        .iter()
        .map(|path| stem_of(path).to_string())
        .collect();
    return Ok(Placing { rows, names });
}

// The databases `queries` read, each with the databases its relations name, which the index brings up to date first
fn read_folders(schemas: &Schemas, queries: &[RowQuery]) -> Vec<String> {
    let mut reads: Vec<String> = Vec::new();
    for query in queries {
        for folder in related_folders(schemas, &query.folder) {
            if !reads.contains(&folder) {
                reads.push(folder);
            }
        }
    }
    return reads;
}

/// The pages of `queries`, on an index that is current. Queries that differ only in their window of rows, such as a
/// board's columns, run once, so their rows are sorted once.
fn windows_of(
    conn: &Connection,
    root: &Path,
    schemas: &Schemas,
    queries: &[RowQuery],
) -> Result<Vec<RowPage>, String> {
    // The queries without their windows, each with the windows asked of it, and where each query's answer is
    let mut kinds: Vec<(String, &RowQuery, Vec<Window>)> = Vec::new();
    let mut places = Vec::with_capacity(queries.len());
    for query in queries {
        let window = Window {
            offset: query.offset,
            limit: query.limit,
        };
        let key = serde_json::to_string(&RowQuery {
            offset: 0,
            limit: 0,
            ..query.clone()
        })
        .map_err(|e| e.to_string())?;
        match kinds.iter().position(|(known, _, _)| *known == key) {
            Some(kind) => {
                places.push((kind, kinds[kind].2.len()));
                kinds[kind].2.push(window);
            }
            None => {
                places.push((kinds.len(), 0));
                kinds.push((key, query, vec![window]));
            }
        }
    }
    let mut answers = Vec::with_capacity(kinds.len());
    for (_, query, windows) in &kinds {
        answers.push(query_windows(conn, root, schemas, query, windows)?);
    }
    return Ok(places
        .into_iter()
        .map(|(kind, at)| answers[kind][at].clone())
        .collect());
}

/// Rows from `offset` on, at most `limit`
#[derive(Debug, Clone, Copy)]
struct Window {
    offset: u32,
    limit: u32,
}

/// What orders a query's rows, worked out once into SQL: its conditions, the joins that put a row once in each group
/// it is in, and the terms of its `ORDER BY`
struct Ordered<'q> {
    where_clause: String,
    /// The arguments the conditions bind, the first of `args`
    where_args: usize,
    /// The arguments the conditions and the groups bind
    group_args: usize,
    args: Vec<Box<dyn ToSql>>,
    /// The rows with their computed values
    from: String,
    /// `from` with a row once in each group it is in
    grouped: String,
    group: Option<(&'q GroupBy, GroupKey)>,
    sub: Option<(&'q GroupBy, GroupKey)>,
    /// Relations the SQL sorts or groups by, see `Plan::related`
    related: Vec<String>,
    /// The terms of the groups and sorts, the first of `order`, which the rows a sort ties share
    ties: usize,
    order: Vec<String>,
}

/// `query`'s conditions, groups and order as SQL, with the computed values they read worked out
fn ordered<'q>(
    conn: &Connection,
    engine: &mut Engine,
    schema: &Schema,
    schemas: &Schemas,
    query: &'q RowQuery,
    today: NaiveDate,
) -> Result<Ordered<'q>, String> {
    let mut plan = Plan {
        conn,
        engine,
        schema,
        schemas,
        query,
        today,
        args: vec![Box::new(query.folder.clone())],
        computed: vec![],
        related: vec![],
    };

    let mut conditions = vec!["pages.folder = ?1".to_string()];
    if let Some(path) = &query.path {
        let path = plan.bind(path.clone());
        conditions.push(format!("pages.path = {path}"));
    }
    for node in &query.filters {
        conditions.extend(plan.node_sql(node));
    }
    let terms = index::match_terms(query.search.as_deref().unwrap_or(""));
    if !terms.is_empty() {
        let terms = plan.bind(terms);
        conditions.push(format!(
            "pages.id IN (SELECT rowid FROM page_text WHERE page_text MATCH {terms})"
        ));
    }
    let where_clause = conditions.join(" AND ");
    let where_args = plan.args.len();
    let group = match &query.group_by {
        Some(group_by) => plan
            .group_key(&group_by.property, "in_group")
            .map(|key| (group_by, key)),
        None => None,
    };
    // Sub-groups only inside groups
    let sub = match (&group, &query.sub_group_by) {
        (Some(_), Some(sub_group_by)) => plan
            .group_key(&sub_group_by.property, "in_sub")
            .map(|key| (sub_group_by, key)),
        _ => None,
    };
    let group_args = plan.args.len();
    let mut order = Vec::new();
    for (group_by, GroupKey { key, .. }) in group.iter().chain(&sub) {
        // Groups in option order, or by their text when the view sorts its groups
        let options = match group_by.sort {
            None => plan.options(&group_by.property),
            Some(_) => None,
        };
        order.extend(plan.order_by(
            key,
            options.as_deref(),
            group_by.sort.unwrap_or(SortDirection::Ascending),
        ));
    }
    for sort in &query.sorts {
        order.extend(plan.sort_sql(sort));
    }
    let ties = order.len();
    if let Some(names) = query.order.as_ref().filter(|names| !names.is_empty()) {
        let names: Vec<String> = names.iter().map(|name| fold(name)).collect();
        let list = plan.bind(serde_json::to_string(&names).unwrap_or_default());
        // A JSON list of file names bound once; rows it doesn't name follow the ones it does
        order.push(format!(
            "coalesce((SELECT CAST(key AS INTEGER) FROM json_each({list}) WHERE value = pages.name LIMIT 1), 1000000000)"
        ));
    }
    order.extend(unsorted_order());

    let Plan {
        args,
        computed,
        related,
        ..
    } = plan;
    let materializing = lap("query: computed values");
    if !related.is_empty() {
        engine.materialize_related(&query.folder, &related)?;
    }
    let from = if computed.is_empty() {
        "pages".to_string()
    } else {
        engine.materialize(&query.folder, &computed)?;
        "pages LEFT JOIN temp.computed c ON c.id = pages.id".to_string()
    };
    drop(materializing);
    // A row once in each group it is in
    let grouped: String = std::iter::once(from.as_str())
        .chain(group.iter().chain(&sub).map(|(_, key)| key.join.as_str()))
        .collect::<Vec<_>>()
        .join(" ");
    return Ok(Ordered {
        where_clause,
        where_args,
        group_args,
        args,
        from,
        grouped,
        group,
        sub,
        related,
        ties,
        order,
    });
}

/// `query`'s page for each of `windows`, its own window left aside: the matching rows are counted, grouped and
/// ordered once
fn query_windows(
    conn: &Connection,
    root: &Path,
    schemas: &Schemas,
    query: &RowQuery,
    windows: &[Window],
) -> Result<Vec<RowPage>, String> {
    let reads = related_folders(schemas, &query.folder);
    let reads_versions = reads.iter().any(|folder| {
        return schemas.get(folder).is_some_and(|schema| {
            return schema
                .properties
                .iter()
                .any(|p| matches!(p.kind, Kind::Created | Kind::Edited));
        });
    });
    let schema = schemas.get(&query.folder).cloned().unwrap_or_default();
    let now = Local::now().naive_local();
    let today = query
        .today
        .as_deref()
        .and_then(|t| NaiveDate::parse_from_str(t, "%Y-%m-%d").ok())
        .unwrap_or(now.date());
    let mut engine = Engine::new(conn, root, schemas, now);
    let Ordered {
        where_clause,
        where_args,
        group_args,
        mut args,
        from,
        grouped,
        group,
        sub,
        related,
        order,
        ..
    } = ordered(conn, &mut engine, &schema, schemas, query, today)?;
    let counting = lap("query: counts and groups");
    let matching: u32 = conn
        .query_row(
            &format!("SELECT count(*) FROM {from} WHERE {where_clause}"),
            params_from_iter(args[..where_args].iter()),
            |r| r.get(0),
        )
        .map_err(sql)?;
    let total: u32 = conn
        .query_row(
            "SELECT count(*) FROM pages WHERE folder = ?1",
            params![query.folder],
            |r| r.get(0),
        )
        .map_err(sql)?;
    let related_titles = if related.is_empty() {
        HashMap::new()
    } else {
        related_titles(conn)?
    };
    let (groups, sub_groups) = match &group {
        Some((group_by, GroupKey { key, kind, .. })) => {
            // With sub-groups, counted by group and sub-group; the second key is NULL without them
            let sub_key = sub.as_ref().map_or("NULL", |(_, sub)| sub.key.as_str());
            let mut statement = conn
                .prepare(&format!(
                    "SELECT {key}, {sub_key}, count(*) FROM {grouped} WHERE {where_clause} GROUP BY 1, 2
                     ORDER BY 1 COLLATE fold, 2 COLLATE fold"
                ))
                .map_err(sql)?;
            let counted = statement
                .query_map(params_from_iter(args[..group_args].iter()), |r| {
                    return Ok((
                        sql_json(r.get_ref(0)?),
                        sql_json(r.get_ref(1)?),
                        r.get::<_, u32>(2)?,
                    ));
                })
                .map_err(sql)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(sql)?;
            let by_group = summed(counted.iter().map(|(g, _, c)| (g.clone(), *c)));
            let title_of = |kind: Option<&Kind>, value: &Value| -> Option<String> {
                let written = value.as_str()?;
                return match kind? {
                    Kind::Relation { .. } | Kind::Reverse { .. } => {
                        related_titles.get(written).cloned()
                    }
                    Kind::Text => Some(index::text_words(conn, written, Days::Shown { today }))
                        .filter(|words| words != written),
                    _ => None,
                };
            };
            let mut groups = order_groups(by_group, kind.as_ref(), group_by, title_of);
            let sub_groups = sub.as_ref().map(|(sub_group_by, sub)| {
                let order = |counted: Vec<(Value, u32)>| {
                    return order_groups(counted, sub.kind.as_ref(), sub_group_by, title_of);
                };
                for group in &mut groups {
                    let inside = counted
                        .iter()
                        .filter(|(g, _, _)| is_in_group(g, &group.value))
                        .map(|(_, s, c)| (s.clone(), *c));
                    group.groups = Some(order(summed(inside)));
                }
                return order(summed(counted.iter().map(|(_, s, c)| (s.clone(), *c))));
            });
            (Some(groups), sub_groups)
        }
        None => (None, None),
    };

    let totals = if query.calculate.is_empty() {
        Vec::new()
    } else {
        let mut statement = conn
            .prepare(&format!(
                "SELECT pages.path, pages.title, pages.properties FROM {from} WHERE {where_clause}"
            ))
            .map_err(sql)?;
        let all = statement
            .query_map(params_from_iter(args[..where_args].iter()), |r| {
                let properties: String = r.get(2)?;
                return Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    serde_json::from_str::<Value>(&properties).unwrap_or(Value::Null),
                ));
            })
            .map_err(sql)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(sql)?;
        calculations(&mut engine, &schema, query, all)?
    };

    drop(counting);
    let _rows = lap("query: rows");
    // One ordered read covering every window, whose rows are read in full only where a window shows them
    let start = windows.iter().map(|w| w.offset).min().unwrap_or(0);
    let end = windows
        .iter()
        .map(|w| w.offset.saturating_add(w.limit))
        .max()
        .unwrap_or(0);
    args.push(Box::new(end.saturating_sub(start)));
    args.push(Box::new(start));
    let mut statement = conn
        .prepare(&format!(
            "SELECT pages.path, pages.title, pages.properties FROM {grouped} WHERE {where_clause}
             ORDER BY {} LIMIT ?{} OFFSET ?{}",
            order.join(", "),
            args.len() - 1,
            args.len()
        ))
        .map_err(sql)?;
    let is_shown = |at: u32| {
        return windows
            .iter()
            .any(|w| at >= w.offset && at - w.offset < w.limit);
    };
    let mut ordered: Vec<Option<Row>> = Vec::new();
    let mut read = statement
        .query(params_from_iter(args.iter()))
        .map_err(sql)?;
    while let Some(r) = read.next().map_err(sql)? {
        let at = start + ordered.len() as u32;
        if !is_shown(at) {
            ordered.push(None);
            continue;
        }
        let properties: String = r.get(2).map_err(sql)?;
        ordered.push(Some(Row {
            path: r.get(0).map_err(sql)?,
            title: r.get(1).map_err(sql)?,
            properties: serde_json::from_str(&properties).unwrap_or(Value::Null),
        }));
    }
    if schema.properties.iter().any(|p| p.kind.is_computed()) {
        for row in ordered.iter_mut().flatten() {
            let computed = engine.display(&query.folder, &row.path)?;
            if let Value::Object(properties) = &mut row.properties {
                properties.extend(computed);
            }
        }
    }
    let reverse: Vec<String> = schema
        .properties
        .iter()
        .filter(|p| matches!(p.kind, Kind::Reverse { .. }))
        .map(|p| p.name.clone())
        .collect();
    return Ok(windows
        .iter()
        .map(|window| {
            let from = window.offset.saturating_sub(start) as usize;
            let to = from
                .saturating_add(window.limit as usize)
                .min(ordered.len());
            return RowPage {
                matching,
                offset: window.offset,
                total,
                rows: ordered
                    .get(from.min(to)..to)
                    .unwrap_or_default()
                    .iter()
                    .flatten()
                    .cloned()
                    .collect(),
                groups: groups.clone(),
                sub_groups: sub_groups.clone(),
                reverse: reverse.clone(),
                reads: reads.clone(),
                reads_versions,
                totals: totals.clone(),
            };
        })
        .collect());
}

/// The query's calculations over `rows`, every matching row's path, title and frontmatter, with the computed
/// values of the properties they name worked out
fn calculations(
    engine: &mut Engine,
    schema: &Schema,
    query: &RowQuery,
    rows: Vec<(String, String, Value)>,
) -> Result<Vec<Total>, String> {
    let is_computed = |name: &str| {
        return schema
            .properties
            .iter()
            .any(|p| p.name == name && p.kind.is_computed());
    };
    let needs_computed = query
        .calculate
        .iter()
        .any(|c| c.property.as_deref().is_some_and(is_computed));
    let mut rows = rows;
    if needs_computed {
        for (path, _, properties) in &mut rows {
            let computed = engine.display(&query.folder, path)?;
            if let Value::Object(properties) = properties {
                properties.extend(computed);
            }
        }
    }
    return Ok(query
        .calculate
        .iter()
        .map(|c| {
            let values: Vec<Value> = rows
                .iter()
                .map(|(_, title, properties)| match &c.property {
                    None => Value::String(title.clone()),
                    Some(name) => properties.get(name).cloned().unwrap_or(Value::Null),
                })
                .collect();
            return Total {
                property: c.property.clone(),
                function: c.function.clone(),
                value: compute::calculate(&c.function, &values).unwrap_or(Value::Null),
            };
        })
        .collect());
}

/// The database and every database its relations, reverse sides and rollups read, so all are fresh
fn related_folders(schemas: &Schemas, folder: &str) -> Vec<String> {
    let mut seen = vec![folder.to_string()];
    let mut next = 0;
    while next < seen.len() {
        let current = seen[next].clone();
        next += 1;
        let Some(schema) = schemas.get(&current) else {
            continue;
        };
        for property in &schema.properties {
            let other = match &property.kind {
                Kind::Relation { database, .. } | Kind::Reverse { database, .. } => database,
                _ => continue,
            };
            if !seen.contains(other) {
                seen.push(other.clone());
            }
        }
    }
    return seen;
}

/// Computed properties that need every row worked out before SQL can filter or sort by them. Stored
/// relations are matched through the links table instead.
fn is_materialized(kind: &Kind) -> bool {
    return !matches!(kind, Kind::Relation { .. }) && kind.is_computed();
}

/// What a relation's link, or a filter's value for it, names in the relation's database: the row
/// `compute::Table::resolve` finds, or no row, which the cell doesn't show and no filter matches
#[derive(Debug, PartialEq, Eq)]
enum Linked {
    Row(String),
    NoRow,
}

impl Linked {
    fn of(table: &compute::Table, target: &str) -> Linked {
        return match table.resolve(target) {
            Some(row) => Linked::Row(table.rows[row].path.clone()),
            None => Linked::NoRow,
        };
    }
}

/// The frontmatter JSON with its texts in words, which a text property reads as, see the index's `words`
const WORDS: &str = "coalesce(pages.words, pages.properties)";

/// A value SQL reads: the title, or a property from the frontmatter JSON or from `temp.computed`
enum Field {
    Title,
    Json {
        doc: &'static str,
        /// Placeholder of the JSON path, such as `?3`
        path: String,
        name: String,
        kind: Option<Kind>,
    },
}

impl Field {
    fn kind(&self) -> Option<&Kind> {
        return match self {
            Field::Title => None,
            Field::Json { kind, .. } => kind.as_ref(),
        };
    }

    fn value(&self) -> String {
        return match self {
            Field::Title => "pages.title".to_string(),
            Field::Json { doc, path, .. } => format!("json_extract({doc}, {path})"),
        };
    }

    /// A date's first or last day as `YYYY-MM-DD`, also of a range, `start/end`
    fn day(&self, end: bool) -> String {
        let value = self.value();
        if end
            && matches!(
                self,
                Field::Json {
                    kind: Some(Kind::Date),
                    ..
                }
            )
        {
            // A range's last day follows its `/`
            return format!("substr(substr({value}, instr({value}, '/') + 1), 1, 10)");
        }
        return format!("substr({value}, 1, 10)");
    }

    /// The value to sort and group by: a date's day, a list's first item
    fn key(&self) -> String {
        return match self {
            Field::Title => self.value(),
            Field::Json { kind: Some(k), .. } if k.is_date() => self.day(false),
            Field::Json {
                kind: Some(Kind::Checkbox),
                ..
            } => format!("coalesce({}, 0)", self.value()),
            Field::Json { doc, path, .. } => format!(
                "CASE json_type({doc}, {path}) WHEN 'array' THEN json_extract({doc}, {path} || '[0]') ELSE {} END",
                self.value()
            ),
        };
    }
}

struct Plan<'q, 'e> {
    conn: &'q Connection,
    /// Loads the rows of a relation's database, which its links are resolved against
    engine: &'q mut Engine<'e>,
    schema: &'q Schema,
    schemas: &'q Schemas,
    query: &'q RowQuery,
    today: NaiveDate,
    args: Vec<Box<dyn ToSql>>,
    /// Computed properties the SQL reads from `temp.computed`
    computed: Vec<String>,
    /// Relations the SQL sorts or groups by, whose pages it reads from `temp.related`
    related: Vec<String>,
}

impl Plan<'_, '_> {
    fn bind(&mut self, value: impl ToSql + 'static) -> String {
        self.args.push(Box::new(value));
        return format!("?{}", self.args.len());
    }

    fn bind_number(&mut self, n: &serde_json::Number) -> String {
        return match n.as_i64() {
            Some(i) => self.bind(i),
            None => self.bind(n.as_f64().unwrap_or(0.0)),
        };
    }

    fn field(&mut self, property: &Option<String>) -> Option<Field> {
        let Some(name) = property else {
            return Some(Field::Title);
        };
        let key = json_key(name)?;
        let kind = self.schema.property(name).map(|p| p.kind.clone());
        let doc = match &kind {
            Some(k) if is_materialized(k) => {
                if !self.computed.contains(name) {
                    self.computed.push(name.clone());
                }
                "c.data"
            }
            Some(Kind::Text) => WORDS,
            _ => "pages.properties",
        };
        let path = self.bind(key);
        return Some(Field::Json {
            doc,
            path,
            name: name.clone(),
            kind,
        });
    }

    fn options(&self, property: &Option<String>) -> Option<Vec<String>> {
        return self
            .schema
            .property(property.as_deref()?)
            .and_then(|p| p.kind.options());
    }

    fn node_sql(&mut self, node: &FilterNode) -> Option<String> {
        let (items, joiner) = match node {
            FilterNode::Condition(filter) => {
                let before = self.args.len();
                let condition = self.filter_sql(filter);
                // A skipped filter must not leave its parameters behind, or the statement's count is off
                if condition.is_none() {
                    self.args.truncate(before);
                }
                return condition;
            }
            FilterNode::Any { any } => (any, " OR "),
            FilterNode::All { all } => (all, " AND "),
        };
        let parts: Vec<String> = items.iter().filter_map(|n| self.node_sql(n)).collect();
        return if parts.is_empty() {
            None
        } else {
            Some(format!("({})", parts.join(joiner)))
        };
    }

    fn filter_sql(&mut self, filter: &Filter) -> Option<String> {
        // A list of values, like Notion's options ticked in a filter: any of them, or for a negative operator
        // none of them
        if let Value::Array(values) = &filter.value {
            let joiner = match filter.op {
                FilterOp::Is | FilterOp::Contains => " OR ",
                FilterOp::IsNot | FilterOp::DoesNotContain => " AND ",
                _ => return None,
            };
            let parts: Vec<String> = values
                .iter()
                .filter_map(|value| {
                    return self.filter_sql(&Filter {
                        property: filter.property.clone(),
                        op: filter.op,
                        value: value.clone(),
                    });
                })
                .collect();
            return if parts.is_empty() {
                None
            } else {
                Some(format!("({})", parts.join(joiner)))
            };
        }
        let field = self.field(&filter.property)?;
        let kind = field.kind().cloned();
        let v = field.value();
        let value = &filter.value;
        let is_number = matches!(
            kind,
            Some(Kind::Number | Kind::Rollup { .. } | Kind::Formula(_))
        );
        return match filter.op {
            FilterOp::IsEmpty | FilterOp::IsNotEmpty => {
                let empty = match &kind {
                    Some(Kind::Relation { database, .. }) => {
                        format!("NOT {}", self.link_exists(&field, database, None)?)
                    }
                    Some(Kind::Checkbox) => format!("coalesce({v}, 0) = 0"),
                    _ => format!("({v} IS NULL OR {v} = '' OR {v} = '[]')"),
                };
                Some(if filter.op == FilterOp::IsEmpty {
                    empty
                } else {
                    format!("NOT ({empty})")
                })
            }
            FilterOp::InGroup => {
                let Some(Kind::Status(options)) = &kind else {
                    return None;
                };
                let group = StatusGroup::parse(value.as_str()?)?;
                let names: Vec<String> = options
                    .iter()
                    .filter(|(_, g)| *g == group)
                    .map(|(name, _)| name.clone())
                    .collect();
                let mut parts: Vec<String> = names
                    .into_iter()
                    .map(|name| format!("fold({v}) = fold({})", self.bind(name)))
                    .collect();
                // A status without a value hasn't started, like Notion's default status
                if group == StatusGroup::Todo {
                    parts.push(format!("{v} IS NULL OR {v} = ''"));
                }
                Some(if parts.is_empty() {
                    "0".to_string()
                } else {
                    format!("({})", parts.join(" OR "))
                })
            }
            FilterOp::Within => {
                if matches!(field, Field::Title) {
                    return None;
                }
                let (start, end) = dates::window(value.as_str()?, self.today)?;
                let (start, end) = (self.bind(start.to_string()), self.bind(end.to_string()));
                Some(format!(
                    "({} <= {end} AND {} >= {start})",
                    field.day(false),
                    field.day(true)
                ))
            }
            FilterOp::Contains => self.contains_sql(&field, value),
            // Like Notion, rows without a value don't contain it
            FilterOp::DoesNotContain => Some(format!(
                "NOT coalesce({}, 0)",
                self.contains_sql(&field, value)?
            )),
            FilterOp::StartsWith | FilterOp::EndsWith => {
                let p = self.bind(value_text(value)?);
                let start = if filter.op == FilterOp::StartsWith {
                    "1".to_string()
                } else {
                    format!("-length(fold({p}))")
                };
                Some(format!(
                    "coalesce(substr(fold({v}), {start}, length(fold({p}))) = fold({p}), 0)"
                ))
            }
            FilterOp::Between => {
                if !kind.as_ref().is_some_and(Kind::is_date) {
                    return None;
                }
                let start = self.day_value(value.get("start")?)?;
                let end = self.day_value(value.get("end")?)?;
                let (start, end) = if start <= end {
                    (start, end)
                } else {
                    (end, start)
                };
                let (start, end) = (self.bind(start), self.bind(end));
                // A range matches when it overlaps, as for `within`
                Some(format!(
                    "({} <= {end} AND {} >= {start})",
                    field.day(false),
                    field.day(true)
                ))
            }
            FilterOp::Is | FilterOp::IsNot => {
                let is_list = matches!(
                    kind,
                    Some(
                        Kind::MultiSelect(_)
                            | Kind::Files
                            | Kind::Relation { .. }
                            | Kind::Reverse { .. }
                    )
                ) || kind.as_ref().is_some_and(|k| self.pages_of(k).is_some());
                let equal = if is_list {
                    format!("coalesce({}, 0)", self.contains_sql(&field, value)?)
                } else if kind.as_ref().is_some_and(Kind::is_date) {
                    let p = self.bind(self.day_value(value)?);
                    format!("{} = {p}", field.day(false))
                } else {
                    match coerce(value, kind.as_ref(), is_number)? {
                        Value::String(s) => format!("fold({v}) = fold({})", self.bind(s)),
                        // A missing checkbox counts as unchecked
                        Value::Bool(b) => format!("coalesce({v}, 0) = {}", self.bind(b as i64)),
                        Value::Number(n) => format!("{v} = {}", self.bind_number(&n)),
                        _ => return None,
                    }
                };
                let is_bool = matches!(coerce(value, kind.as_ref(), false), Some(Value::Bool(_)));
                Some(match (filter.op, is_list || is_bool) {
                    (FilterOp::Is, _) => equal,
                    (_, true) => format!("NOT ({equal})"),
                    // Like Notion, "is not" keeps rows where the property is empty
                    _ => format!("({v} IS NULL OR NOT ({equal}))"),
                })
            }
            FilterOp::Above | FilterOp::Below | FilterOp::OnOrAfter | FilterOp::OnOrBefore => {
                let op = match filter.op {
                    FilterOp::Above => ">",
                    FilterOp::Below => "<",
                    FilterOp::OnOrAfter => ">=",
                    _ => "<=",
                };
                if kind.as_ref().is_some_and(Kind::is_date) {
                    let p = self.bind(self.day_value(value)?);
                    return Some(format!("{} {op} {p}", field.day(false)));
                }
                let p = match coerce(value, kind.as_ref(), is_number)? {
                    Value::Number(n) => self.bind_number(&n),
                    Value::String(s) => self.bind(s),
                    _ => return None,
                };
                Some(format!("{v} {op} {p}"))
            }
        };
    }

    /// A date filter's day: `YYYY-MM-DD`, or `today`, `yesterday` or `tomorrow` in the person's time zone
    fn day_value(&self, value: &Value) -> Option<String> {
        let text = value_text(value)?;
        return Some(match dates::relative_day(&text, self.today) {
            Some(day) => day.to_string(),
            None => text,
        });
    }

    /// Text contains the value, or a list (multi-select, relation, rollup) has it as an item
    fn contains_sql(&mut self, field: &Field, value: &Value) -> Option<String> {
        return match (field, field.kind()) {
            (Field::Title, _) => {
                let p = self.bind(value_text(value)?);
                Some(format!("instr(fold(pages.title), fold({p})) > 0"))
            }
            (_, Some(Kind::Relation { database, .. })) => {
                let target = self.relation_target(database, value)?;
                self.link_exists(field, database, Some(&target))
            }
            (
                Field::Json {
                    doc, path, kind, ..
                },
                _,
            ) => {
                // Computed relations and rollups of pages list the paths of the rows they found, so a name without a row
                // matches none; the SQL still names the value's path, which the field bound
                let needle = match kind.as_ref().and_then(|k| self.pages_of(k)) {
                    Some(database) => match self.relation_target(&database, value)? {
                        Linked::Row(path) => path,
                        Linked::NoRow => return Some(format!("(0 AND json_type({doc}, {path}))")),
                    },
                    None => value_text(value)?,
                };
                let p = self.bind(needle);
                Some(format!(
                    "(CASE json_type({doc}, {path}) WHEN 'array'
                      THEN EXISTS (SELECT 1 FROM json_each({doc}, {path}) WHERE fold(json_each.value) = fold({p}))
                      ELSE instr(fold(json_extract({doc}, {path})), fold({p})) > 0 END)"
                ))
            }
        };
    }

    /// The database whose rows a computed property's values are: a relation's or reverse side's target, and for a
    /// `show` rollup of the related rows themselves or of their relation, that one's. `None` for values that aren't
    /// pages.
    fn pages_of(&self, kind: &Kind) -> Option<String> {
        let target = |kind: &Kind| match kind {
            Kind::Relation { database, .. } | Kind::Reverse { database, .. } => {
                Some(database.clone())
            }
            _ => None,
        };
        let Kind::Rollup {
            relation,
            property,
            function,
        } = kind
        else {
            return target(kind);
        };
        if *function != RollupFunction::Show {
            return None;
        }
        let related = target(&self.schema.property(relation)?.kind)?;
        return match self.schemas.get(&related)?.property(property) {
            Some(shown) => target(&shown.kind),
            // The title of related rows reads as the pages themselves
            None if property == TITLE_KEY => Some(related),
            None => None,
        };
    }

    /// What a relation filter's value names in the relation's database: for `$this`, the page showing the view,
    /// else the value, read as a relation's link is
    fn relation_target(&mut self, database: &str, value: &Value) -> Option<Linked> {
        let text = value_text(value)?;
        let text = match text == THIS_PAGE {
            true => self.query.this.clone()?,
            false => text,
        };
        let table = self.engine.table(database).ok()?;
        return Some(Linked::of(&table, &text));
    }

    /// A stored relation has a link to `target` in the relation's database, or without one to any row, looked up in
    /// the links table. Which written links name a row, and which `target`, is worked out here as the cell resolves
    /// them, and SQL compares the links' text with that list, so a link that names no row counts as no value.
    fn link_exists(
        &mut self,
        field: &Field,
        database: &str,
        target: Option<&Linked>,
    ) -> Option<String> {
        let Field::Json { name, .. } = field else {
            return None;
        };
        let table = self.engine.table(database).ok()?;
        let written: Vec<String> = self
            .conn
            .prepare_cached(
                "SELECT DISTINCT links.target FROM links JOIN pages ON pages.id = links.source
                 WHERE pages.folder = ?1 AND links.property = ?2",
            )
            .and_then(|mut s| {
                return s
                    .query_map(params![self.query.folder, name], |r| r.get(0))?
                    .collect();
            })
            .ok()?;
        let matching: Vec<String> = written
            .into_iter()
            .filter(|link| match (Linked::of(&table, link), target) {
                (Linked::NoRow, _) => false,
                (row, Some(target)) => row == *target,
                (_, None) => true,
            })
            .collect();
        let property = self.bind(name.clone());
        let targets = self.bind(serde_json::to_string(&matching).ok()?);
        return Some(format!(
            "EXISTS (SELECT 1 FROM links WHERE links.source = pages.id AND links.property = {property}
             AND links.target IN (SELECT value FROM json_each({targets})))"
        ));
    }

    fn sort_sql(&mut self, sort: &Sort) -> Vec<String> {
        // A relation sorts by its pages' titles in order
        if let Some(name) = self.related(&sort.property) {
            let key = format!(
                "(SELECT titles FROM temp.related r WHERE r.id = pages.id AND r.property = {name})"
            );
            return self.order_by(&key, None, sort.direction);
        }
        let Some(field) = self.field(&sort.property) else {
            return vec![];
        };
        let options = field.kind().and_then(Kind::options);
        return self.order_by(&field.key(), options.as_deref(), sort.direction);
    }

    /// Select and status sort by option order. Empty values go last in either direction, like Notion.
    fn order_by(
        &mut self,
        key: &str,
        options: Option<&[String]>,
        direction: SortDirection,
    ) -> Vec<String> {
        let direction = match direction {
            SortDirection::Ascending => "ASC",
            SortDirection::Descending => "DESC",
        };
        let order = match options {
            Some(options) if !options.is_empty() => {
                let cases: Vec<String> = options
                    .iter()
                    .enumerate()
                    .map(|(i, option)| format!("WHEN {} THEN {i}", self.bind(option.clone())))
                    .collect();
                // Values that aren't an option sort after the options, by their text
                format!(
                    "CASE {key} {} ELSE {} END {direction}, {key} COLLATE fold {direction}",
                    cases.join(" "),
                    options.len()
                )
            }
            _ => format!("{key} COLLATE fold {direction}"),
        };
        return vec![format!("({key} IS NULL OR {key} = '')"), order];
    }

    /// What groups rows by `property`, as Notion groups them: a row with several values, a multi-select's options or a
    /// relation's pages, is in the group of each, so its values join the rows as `alias`
    fn group_key(&mut self, property: &Option<String>, alias: &str) -> Option<GroupKey> {
        let mut field = self.field(property)?;
        // A text groups by its value as written, which a row dropped in the group takes
        if let Field::Json { doc, kind, .. } = &mut field {
            if matches!(kind, Some(Kind::Text)) {
                *doc = "pages.properties";
            }
        }
        let kind = field.kind().cloned();
        // A relation groups by the pages its cell shows, whose links are the groups' values, so a link to a page that
        // is gone makes no group, and one page written in two ways one
        if let Some(name) = self.related(property) {
            return Some(GroupKey {
                key: format!("{alias}.link"),
                kind,
                join: format!(
                    "LEFT JOIN temp.related_rows {alias} ON {alias}.id = pages.id AND {alias}.property = {name}"
                ),
            });
        }
        if let (Field::Json { doc, path, .. }, Some(Kind::MultiSelect(_))) = (&field, &kind) {
            let items = format!(
                "json_each(CASE json_type({doc}, {path}) WHEN 'array' THEN json_extract({doc}, {path})
                  ELSE json_array(json_extract({doc}, {path})) END)"
            );
            // An option listed twice is one
            return Some(GroupKey {
                key: format!("{alias}.value"),
                kind,
                join: format!(
                    "LEFT JOIN {items} {alias} ON NOT EXISTS (SELECT 1 FROM {items} earlier
                      WHERE earlier.key < {alias}.key AND fold(earlier.value) = fold({alias}.value))"
                ),
            });
        }
        return Some(GroupKey {
            key: field.key(),
            kind,
            join: String::new(),
        });
    }

    /// The name of `property` as bound, for a relation or a reverse side, whose pages `temp.related` and
    /// `temp.related_rows` then hold; `None` for any other property
    fn related(&mut self, property: &Option<String>) -> Option<String> {
        let name = property.as_ref()?;
        let kind = &self.schema.property(name)?.kind;
        if !matches!(kind, Kind::Relation { .. } | Kind::Reverse { .. }) {
            return None;
        }
        if !self.related.contains(name) {
            self.related.push(name.clone());
        }
        return Some(self.bind(name.clone()));
    }
}

/// What rows are grouped by
struct GroupKey {
    /// The SQL of a row's group
    key: String,
    kind: Option<Kind>,
    /// The SQL that joins a row's values to it, each a group it is in; empty for a property with one value
    join: String,
}

/// A filter value as the property type compares it: numbers for numbers, booleans for checkboxes
fn coerce(value: &Value, kind: Option<&Kind>, is_number: bool) -> Option<Value> {
    return match (value, kind) {
        (Value::Null, _) => None,
        (Value::String(s), _) if s.is_empty() => None,
        (Value::String(s), Some(Kind::Checkbox)) => Some(Value::Bool(s == "true")),
        (Value::String(s), _) if is_number => Some(
            s.trim()
                .parse::<f64>()
                .ok()
                .and_then(serde_json::Number::from_f64)
                .map(Value::Number)
                .unwrap_or(value.clone()),
        ),
        (Value::Number(_) | Value::Bool(_) | Value::String(_), _) => Some(value.clone()),
        _ => None,
    };
}

fn value_text(value: &Value) -> Option<String> {
    return match value {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    };
}

fn sql_json(value: ValueRef) -> Value {
    return match value {
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).to_string()),
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => number_json(f),
        ValueRef::Null | ValueRef::Blob(_) => Value::Null,
    };
}

/// Counts of the same value added up, in the order each value first comes
fn summed(counted: impl Iterator<Item = (Value, u32)>) -> Vec<(Value, u32)> {
    let mut out: Vec<(Value, u32)> = Vec::new();
    for (value, count) in counted {
        match out.iter_mut().find(|(v, _)| *v == value) {
            Some((_, sum)) => *sum += count,
            None => out.push((value, count)),
        }
    }
    return out;
}

/// Whether a row whose group key is `value` is in the group `group` that `order_groups` made: an option's by its
/// text without case or accents, a checkbox's by its state, the group without a value by an empty one
pub(super) fn is_in_group(value: &Value, group: &Value) -> bool {
    return match (value, group) {
        (Value::Null, Value::Null) => true,
        (Value::String(s), Value::Null) => s.is_empty(),
        (Value::String(a), Value::String(b)) => {
            kioku_format::text::fold(a) == kioku_format::text::fold(b)
        }
        (Value::Number(n), Value::Bool(b)) => (n.as_i64() == Some(1)) == *b,
        (a, b) => a == b,
    };
}

/// Groups in option order, then other values, then rows without a value. Unless `hide_empty`, every
/// option shows, also without rows, and so does the group without a value, as Notion's "No Select", except a
/// checkbox's, which has none, and a status's while every row has one.
fn order_groups(
    counted: Vec<(Value, u32)>,
    kind: Option<&Kind>,
    by: &GroupBy,
    title_of: impl Fn(Option<&Kind>, &Value) -> Option<String>,
) -> Vec<RowGroup> {
    let hide_empty = by.hide_empty;
    let mut groups = Vec::new();
    let mut rest: Vec<(Value, u32)> = Vec::new();
    let mut empty = 0;
    for (value, count) in counted {
        match &value {
            Value::Null => empty += count,
            Value::String(s) if s.is_empty() => empty += count,
            _ => rest.push((value, count)),
        }
    }
    let options = match kind {
        Some(Kind::Checkbox) => Some(vec![Value::Bool(false), Value::Bool(true)]),
        Some(k) => k
            .options()
            .map(|o| o.into_iter().map(Value::String).collect()),
        None => None,
    };
    for option in options.unwrap_or_default() {
        let count: u32 = rest
            .iter()
            .filter(|(v, _)| is_in_group(v, &option))
            .map(|(_, c)| c)
            .sum();
        rest.retain(|(v, _)| !is_in_group(v, &option));
        if count > 0 || !hide_empty {
            groups.push(RowGroup {
                value: option,
                title: None,
                count,
                groups: None,
            });
        }
    }
    groups.extend(rest.into_iter().map(|(value, count)| RowGroup {
        title: title_of(kind, &value),
        value,
        count,
        groups: None,
    }));
    // A sorted grouping orders the groups by their text, rows without a value still last
    if let Some(direction) = by.sort {
        let text = |g: &RowGroup| -> String {
            return match &g.value {
                Value::String(s) => kioku_format::text::fold(s),
                other => other.to_string(),
            };
        };
        groups.sort_by_key(text);
        if direction == SortDirection::Descending {
            groups.reverse();
        }
    }
    // A checkbox is never without a value, and a status shows its group without one only while a row has none, as
    // Notion's status always starts with a value
    let has_no_value = kind.is_some_and(|k| !matches!(k, Kind::Checkbox | Kind::Status(_)));
    if empty > 0 || (!hide_empty && has_no_value) {
        groups.push(RowGroup {
            value: Value::Null,
            title: None,
            count: empty,
            groups: None,
        });
    }
    return groups;
}

/// The titles of the pages rows group by, by the links their groups have as values
fn related_titles(conn: &Connection) -> Result<HashMap<String, String>, String> {
    let mut statement = conn
        .prepare("SELECT DISTINCT link, title FROM temp.related_rows")
        .map_err(sql)?;
    let titles = statement
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(sql)?
        .collect::<Result<HashMap<String, String>, _>>();
    return titles.map_err(sql);
}

/// SQLite's JSON path to a top-level key. A quoted key ends at the next `"`, with no escape, so a name with a
/// quote goes unquoted, which ends at `.` or `[` instead. A name with both can't be addressed.
fn json_key(name: &str) -> Option<String> {
    if !name.contains('"') {
        return Some(format!("$.\"{name}\""));
    }
    if name.contains(['.', '[']) {
        return None;
    }
    return Some(format!("$.{name}"));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::index::open;
    use serde_json::json;
    use std::fs;

    /// A copy of the playground workspace without `inventory/`, its 1,500 rows, which no query here reads, for a test
    /// that changes its files
    fn playground() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/playground/workspace");
        copy(&workspace, dir.path(), &workspace.join("inventory"));
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        let conn = open(dir.path()).unwrap();
        return (dir, conn);
    }

    /// One copy of `playground()` for every test that only reads it, made and indexed once, with a connection of the
    /// test's own. A static is never dropped, so the copy stays in the temporary folder for the system to clear.
    fn read_only_playground() -> (&'static tempfile::TempDir, Connection) {
        static SHARED: std::sync::OnceLock<tempfile::TempDir> = std::sync::OnceLock::new();
        let dir = SHARED.get_or_init(|| {
            let (dir, mut conn) = playground();
            index::refresh(&mut conn, dir.path(), None).unwrap();
            return dir;
        });
        return (dir, open(dir.path()).unwrap());
    }

    /// Copies the folder `from` into `to`, leaving out `skip`
    fn copy(from: &Path, to: &Path, skip: &Path) {
        fs::create_dir_all(to).unwrap();
        for entry in fs::read_dir(from).unwrap().flatten() {
            if entry.path() == skip {
                continue;
            }
            let target = to.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy(&entry.path(), &target, skip);
            } else {
                fs::copy(entry.path(), target).unwrap();
            }
        }
    }

    fn query(folder: &str, filters: Value) -> RowQuery {
        return RowQuery {
            folder: folder.into(),
            path: None,
            filters: serde_json::from_value(filters).unwrap(),
            sorts: vec![],
            group_by: None,
            sub_group_by: None,
            offset: 0,
            limit: 100,
            order: None,
            this: None,
            today: Some("2026-10-14".into()),
            search: None,
            calculate: vec![],
        };
    }

    fn run(conn: &mut Connection, root: &Path, query: &RowQuery) -> RowPage {
        return query_rows(conn, root, query).unwrap();
    }

    fn row<'p>(page: &'p RowPage, title: &str) -> &'p Value {
        return &page
            .rows
            .iter()
            .find(|r| r.title == title)
            .unwrap()
            .properties;
    }

    fn titles(page: &RowPage) -> Vec<&str> {
        return page.rows.iter().map(|r| r.title.as_str()).collect();
    }

    #[test]
    fn relations_show_on_both_sides() {
        let (dir, mut conn) = read_only_playground();
        let pillars = run(&mut conn, dir.path(), &query("pillars", json!([])));
        let health = row(&pillars, "Health");
        assert_eq!(
            health["Goal Outcomes"],
            json!([
                { "path": "goal-outcomes/squat-100-kg.md", "title": "Squat 100 kg" },
                { "path": "goal-outcomes/sub-four-marathon.md", "title": "Sub-four marathon" }
            ])
        );
        assert_eq!(health["Outcomes"], json!(2));
        // A rollup showing the related rows' titles lists the pages
        assert_eq!(
            health["Routines"],
            json!([
                { "path": "habits/meditate.md", "title": "Meditate" },
                { "path": "habits/workout.md", "title": "Workout" }
            ])
        );
        let mut reverse = pillars.reverse.clone();
        reverse.sort();
        assert_eq!(reverse, ["Goal Outcomes", "Habits", "Knowledge Lab"]);

        let outcomes = run(&mut conn, dir.path(), &query("goal-outcomes", json!([])));
        let squat = row(&outcomes, "Squat 100 kg");
        assert_eq!(
            squat["Pillar"],
            json!([{ "path": "pillars/health.md", "title": "Health" }])
        );
        // A rollup through a relation of the related rows
        assert_eq!(
            squat["Year"],
            json!([{ "path": "annual-reviews/2026.md", "title": "2026" }])
        );
        assert_eq!(squat["Project hours"], json!(18));
    }

    #[test]
    fn finds_one_row_by_its_file_whose_name_isnt_its_title_with_its_computed_values() {
        let (dir, mut conn) = read_only_playground();
        let page = run(
            &mut conn,
            dir.path(),
            &RowQuery {
                path: Some("property-types/everything-filled.md".into()),
                limit: 1,
                ..query("property-types", json!([]))
            },
        );
        assert_eq!(titles(&page), vec!["Everything filled"]);
        let values = &page.rows[0].properties;
        assert_eq!(values["Related count"], json!(2));
        for name in ["Created", "Edited"] {
            assert!(values[name].is_string(), "{name} is {}", values[name]);
        }
    }

    #[test]
    fn calculates_over_every_matching_row_not_only_those_returned() {
        let (dir, mut conn) = read_only_playground();
        let all = run(&mut conn, dir.path(), &query("projects", json!([])));
        let hours: Vec<f64> = all
            .rows
            .iter()
            .filter_map(|r| r.properties.get("Hours").and_then(Value::as_f64))
            .collect();
        let mut calculated = query("projects", json!([]));
        calculated.limit = 2;
        calculated.calculate = vec![
            Calculation {
                property: None,
                function: "count".into(),
            },
            Calculation {
                property: Some("Hours".into()),
                function: "sum".into(),
            },
            Calculation {
                property: Some("Hours".into()),
                function: "empty".into(),
            },
            Calculation {
                property: Some("Hours".into()),
                function: "median".into(),
            },
        ];
        let page = run(&mut conn, dir.path(), &calculated);
        let values: Vec<Value> = page.totals.iter().map(|t| t.value.clone()).collect();
        assert_eq!(page.rows.len(), 2);
        assert_eq!(values[0].as_f64(), Some(all.matching as f64));
        assert_eq!(values[1].as_f64(), Some(hours.iter().sum::<f64>()));
        assert_eq!(
            values[2].as_f64(),
            Some((all.rows.len() - hours.len()) as f64)
        );
        assert_eq!(values[3], Value::Null);
    }

    #[test]
    fn relations_find_their_periods_and_rollups_average() {
        let (dir, mut conn) = read_only_playground();
        let first_week = json!([
            { "property": "Date", "op": "above", "value": "2026-09-06" },
            { "property": "Date", "op": "below", "value": "2026-09-14" }
        ]);
        let tracking = run(&mut conn, dir.path(), &query("daily-tracking", first_week));
        let steps: Vec<f64> = tracking
            .rows
            .iter()
            .map(|r| r.properties["Steps"].as_f64().unwrap())
            .collect();
        assert_eq!(steps.len(), 7);
        let average = steps.iter().sum::<f64>() / 7.0;

        let weeks = run(&mut conn, dir.path(), &query("weekly-reviews", json!([])));
        assert_eq!(weeks.total, 9);
        let first = row(&weeks, "2026-W37");
        assert!((first["Average steps"].as_f64().unwrap() - average).abs() < 1e-9);
        assert_eq!(first["Days tracked"], json!(7));
        // Workouts are on Monday, Wednesday and Friday
        assert_eq!(first["Workouts"], json!(3));
        assert_eq!(
            first["Month"],
            json!([{ "path": "monthly-reviews/2026-09.md", "title": "2026-09" }])
        );
        assert_eq!(first["Quarter"][0]["title"], json!("2026-Q3"));
        assert_eq!(row(&weeks, "2026-W45")["Days tracked"], json!(4));
        assert_eq!(
            row(&weeks, "2026-W45")["Month"][0]["title"],
            json!("2026-11")
        );

        // A rollup of a rollup: September's weeks start on 7, 14, 21 and 28 September
        let months = run(&mut conn, dir.path(), &query("monthly-reviews", json!([])));
        let september: f64 = ["2026-W37", "2026-W38", "2026-W39", "2026-W40"]
            .iter()
            .map(|w| row(&weeks, w)["Average steps"].as_f64().unwrap())
            .sum::<f64>()
            / 4.0;
        let found = row(&months, "2026-09")["Average steps"].as_f64().unwrap();
        assert!((found - september).abs() < 1e-9);
        let years = run(&mut conn, dir.path(), &query("annual-reviews", json!([])));
        assert_eq!(row(&years, "2026")["Quarter count"], json!(2));
    }

    #[test]
    fn formulas_compute_sort_and_filter() {
        let (dir, mut conn) = read_only_playground();
        let above = json!([{ "property": "Progress", "op": "above", "value": 0.5 }]);
        let mut by_progress = query("goal-outcomes", above);
        by_progress.sorts = vec![Sort {
            property: Some("Progress".into()),
            direction: SortDirection::Descending,
        }];
        let page = run(&mut conn, dir.path(), &by_progress);
        assert_eq!(
            titles(&page),
            ["Save 5000", "Sub-four marathon", "Squat 100 kg"]
        );
        assert_eq!(row(&page, "Squat 100 kg")["Progress"], json!(0.8));

        let mondays = json!([{ "property": "Weekday", "op": "is", "value": "monday" }]);
        let tracking = run(&mut conn, dir.path(), &query("daily-tracking", mondays));
        assert_eq!(tracking.matching, 9);
        assert_eq!(row(&tracking, "2026-09-07")["Weekday"], json!("Monday"));
        let quarters = run(&mut conn, dir.path(), &query("quarter-reviews", json!([])));
        assert_eq!(row(&quarters, "2026-Q4")["Is recent"], json!(true));
        assert_eq!(row(&quarters, "2026-Q3")["Is recent"], json!(false));
    }

    #[test]
    fn filters_nest_and_match_relations_groups_and_dates() {
        let (dir, mut conn) = read_only_playground();
        let inbox = json!([{ "any": [
            { "property": "Status", "op": "is_empty" },
            { "property": "Knowledge Lab", "op": "is_empty" },
            { "property": null, "op": "contains", "value": "<<" }
        ] }]);
        let page = run(&mut conn, dir.path(), &query("notes", inbox));
        assert_eq!(
            titles(&page),
            ["Idea for a short story <<", "Stretching routine"]
        );

        let open = json!([{ "any": [
            { "property": "Stage", "op": "in_group", "value": "todo" },
            { "property": "Stage", "op": "in_group", "value": "doing" }
        ] }]);
        assert_eq!(
            run(&mut conn, dir.path(), &query("projects", open)).matching,
            4
        );

        // 14 October 2026 is a Wednesday, and weeks start on Monday
        let this_week = json!([{ "property": "Date", "op": "within", "value": "this_week" }]);
        let page = run(&mut conn, dir.path(), &query("daily", this_week));
        assert_eq!(page.matching, 7);
        assert_eq!(titles(&page)[0], "2026-10-12");

        // Daily runs from 7 September to 5 November 2026
        let count = |conn: &mut Connection, filters: Value| -> u32 {
            return run(conn, dir.path(), &query("daily", filters)).matching;
        };
        let quarter = json!([{ "property": "Date", "op": "within", "value": "this_quarter" }]);
        assert_eq!(count(&mut conn, quarter), 36);
        let last = json!([{ "property": "Date", "op": "within", "value": "last_quarter" }]);
        assert_eq!(count(&mut conn, last), 24);
        let from_today = json!([{ "property": "Date", "op": "on_or_after", "value": "today" }]);
        assert_eq!(count(&mut conn, from_today), 23);
        let after_today = json!([{ "property": "Date", "op": "above", "value": "today" }]);
        assert_eq!(count(&mut conn, after_today), 22);
        let until = json!([{ "property": "Date", "op": "on_or_before", "value": "yesterday" }]);
        assert_eq!(count(&mut conn, until), 37);
        let today = json!([{ "property": "Date", "op": "is", "value": "today" }]);
        assert_eq!(
            titles(&run(&mut conn, dir.path(), &query("daily", today))),
            ["2026-10-14"]
        );

        let day = json!([{ "property": "Day", "op": "contains", "value": "$this" }]);
        let mut this_day = query("daily-tracking", day);
        this_day.this = Some("daily/2026-09-08.md".into());
        assert_eq!(
            titles(&run(&mut conn, dir.path(), &this_day)),
            ["2026-09-08"]
        );
        // A row by its full path, as the Notion import writes it, or by its file name, as the window does
        for value in ["daily/2026-09-08", "2026-09-08"] {
            let day = json!([{ "property": "Day", "op": "contains", "value": value }]);
            assert_eq!(
                titles(&run(&mut conn, dir.path(), &query("daily-tracking", day))),
                ["2026-09-08"]
            );
        }
        let week = json!([{ "property": "Week", "op": "contains", "value": "$this" }]);
        let mut this_week = query("daily-tracking", week);
        this_week.this = Some("weekly-reviews/2026-w37.md".into());
        assert_eq!(run(&mut conn, dir.path(), &this_week).matching, 7);
        // The word `this` is only a word, a row of that name
        let word = json!([{ "property": "Week", "op": "contains", "value": "this" }]);
        let mut this_word = query("daily-tracking", word);
        this_word.this = Some("weekly-reviews/2026-w37.md".into());
        assert_eq!(run(&mut conn, dir.path(), &this_word).matching, 0);

        let money = json!([{ "property": "Category", "op": "contains", "value": "money" }]);
        assert_eq!(
            run(&mut conn, dir.path(), &query("projects", money)).matching,
            2
        );
        let reverse =
            json!([{ "property": "Goal Outcomes", "op": "contains", "value": "Squat 100 kg" }]);
        assert_eq!(
            titles(&run(&mut conn, dir.path(), &query("pillars", reverse))),
            ["Health"]
        );
        let rollup = json!([{ "property": "Workouts", "op": "above", "value": 2 }]);
        assert_eq!(
            run(&mut conn, dir.path(), &query("weekly-reviews", rollup)).matching,
            8
        );
    }

    /// The rows a linked view's view `yaml` shows on the page at `this` (`view_query`)
    fn linked_rows(conn: &mut Connection, root: &Path, yaml: &str, this: &str) -> Vec<String> {
        use crate::modules::database::definition;
        use crate::modules::database::view_query::{view_query, ViewDatabase, ViewSource};
        let view = definition::read_view(&kioku_format::yaml::to_json(yaml).unwrap(), "");
        let schemas = Schemas::load(root).unwrap();
        let folder = schemas
            .find_folder(view.database.as_deref().unwrap())
            .unwrap();
        let read = schemas.definition(&folder).unwrap();
        let database = ViewDatabase::from(&definition::database(&folder, &read, &schemas));
        let source = ViewSource::Shown {
            view: Box::new(view),
        };
        let shown = view_query(
            &folder,
            &database,
            &source,
            Some(this.into()),
            Some("2026-10-14".into()),
            None,
        );
        let mut query = shown.query;
        query.limit = 100;
        let page = run(conn, root, &query);
        return titles(&page).into_iter().map(String::from).collect();
    }

    #[test]
    fn a_view_shows_the_rows_related_to_its_page_through_either_side() {
        let (dir, mut conn) = read_only_playground();
        // Recipes declares Ingredients, so on Ingredients the relation is the reverse side Recipes
        let ingredients =
            "database: Ingredients\nfilter:\n  - property: Recipes\n    contains: $this\n";
        assert_eq!(
            linked_rows(&mut conn, dir.path(), ingredients, "recipes/pancakes.md"),
            ["Butter", "Eggs", "Flour", "Milk"]
        );
        // The declaring side, shown on an ingredient
        let recipes =
            "database: Recipes\nfilter:\n  - property: Ingredients\n    contains: $this\n";
        assert_eq!(
            linked_rows(&mut conn, dir.path(), recipes, "ingredients/butter.md"),
            ["Pancakes"]
        );
        // On a page no row relates to, neither side shows a row
        assert!(linked_rows(&mut conn, dir.path(), ingredients, "life-hub.md").is_empty());
    }

    #[test]
    fn a_date_filter_takes_days_relative_to_today_as_notions() {
        let (dir, mut conn) = read_only_playground();
        // Daily runs from 7 September to 5 November 2026, and today is 14 October
        let count = |conn: &mut Connection, op: &str, value: &str| -> u32 {
            let filter = json!([{ "property": "Date", "op": op, "value": value }]);
            return run(conn, dir.path(), &query("daily", filter)).matching;
        };
        // From 7 October on, and from 14 September on
        assert_eq!(count(&mut conn, "on_or_after", "one_week_ago"), 30);
        assert_eq!(count(&mut conn, "on_or_after", "one_month_ago"), 53);
        assert_eq!(count(&mut conn, "above", "one_week_ago"), 29);
        // Until 21 October, and on 14 November, which has no page
        assert_eq!(count(&mut conn, "on_or_before", "one_week_from_now"), 45);
        assert_eq!(count(&mut conn, "is", "one_month_from_now"), 0);
        let filter = json!([{ "property": "Date", "op": "is", "value": "one_month_ago" }]);
        assert_eq!(
            titles(&run(&mut conn, dir.path(), &query("daily", filter))),
            ["2026-09-14"]
        );
        let next = json!([{ "property": "Date", "op": "within", "value": "next_365_days" }]);
        assert_eq!(
            run(&mut conn, dir.path(), &query("daily", next)).matching,
            23
        );
    }

    #[test]
    fn notions_operators_match_text_lists_and_date_spans() {
        let (dir, mut conn) = read_only_playground();
        let mut count = |folder: &str, filters: Value| -> u32 {
            return run(&mut conn, dir.path(), &query(folder, filters)).matching;
        };
        let all = count("Projects", json!([]));
        let money = count(
            "Projects",
            json!([{ "property": "Category", "op": "contains", "value": "Money" }]),
        );
        // Rows without a category don't contain Money either, so they stay
        let not_money = count(
            "Projects",
            json!([{ "property": "Category", "op": "does_not_contain", "value": "money" }]),
        );
        assert_eq!((money, money + not_money), (2, all));

        // Several ticked options match any of them, and a negative operator none of them
        let one = |conn: &mut Connection, stage: &str| -> u32 {
            let filter = json!([{ "property": "Stage", "op": "is", "value": stage }]);
            return run(conn, dir.path(), &query("projects", filter)).matching;
        };
        let (shipped, building) = (one(&mut conn, "Shipped"), one(&mut conn, "Building"));
        let mut count = |folder: &str, filters: Value| -> u32 {
            return run(&mut conn, dir.path(), &query(folder, filters)).matching;
        };
        let either = json!([{ "property": "Stage", "op": "is", "value": ["Shipped", "Building"] }]);
        assert_eq!(count("Projects", either), shipped + building);
        let neither =
            json!([{ "property": "Stage", "op": "is_not", "value": ["Shipped", "Building"] }]);
        assert_eq!(count("Projects", neither), all - shipped - building);

        let starts = json!([{ "property": null, "op": "starts_with", "value": "idea FOR" }]);
        let ends = json!([{ "property": null, "op": "ends_with", "value": "<<" }]);
        let page = run(&mut conn, dir.path(), &query("notes", starts));
        assert_eq!(titles(&page), ["Idea for a short story <<"]);
        let page = run(&mut conn, dir.path(), &query("notes", ends));
        assert_eq!(titles(&page), ["Idea for a short story <<"]);

        // 14 October 2026 is today in these queries; both days are included
        let span = json!([{ "property": "Date", "op": "between",
            "value": { "start": "2026-10-12", "end": "today" } }]);
        let page = run(&mut conn, dir.path(), &query("daily", span));
        assert_eq!(titles(&page), ["2026-10-12", "2026-10-13", "2026-10-14"]);
    }

    #[test]
    fn sorted_groups_go_by_their_text_with_empty_ones_last() {
        let (dir, mut conn) = read_only_playground();
        let mut projects = query("projects", json!([]));
        projects.group_by = Some(GroupBy {
            property: Some("Stage".into()),
            hide_empty: true,
            sort: Some(SortDirection::Descending),
        });
        let page = run(&mut conn, dir.path(), &projects);
        let groups: Vec<String> = page
            .groups
            .unwrap()
            .iter()
            .map(|g| g.value.as_str().unwrap_or("none").to_string())
            .collect();
        let mut sorted = groups.clone();
        sorted.sort();
        sorted.reverse();
        assert_eq!(groups, sorted);
        // The rows follow their groups, so a group's rows come before the next group's
        let stages: Vec<&str> = page
            .rows
            .iter()
            .map(|r| r.properties["Stage"].as_str().unwrap_or_default())
            .collect();
        let mut by_stage = stages.clone();
        by_stage.sort();
        by_stage.reverse();
        assert_eq!(stages, by_stage);
    }

    #[test]
    fn groups_follow_option_order_and_can_hide_empty_ones() {
        let (dir, mut conn) = read_only_playground();
        let office = json!([{ "property": "Situation", "op": "contains", "value": "Office" }]);
        let mut office = query("habits", office);
        office.group_by = Some(GroupBy {
            property: Some("Bundle".into()),
            hide_empty: false,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &office);
        let groups: Vec<(Value, u32)> = page
            .groups
            .unwrap()
            .into_iter()
            .map(|g| (g.value, g.count))
            .collect();
        assert_eq!(
            groups,
            [
                (json!("Wake up"), 0),
                (json!("Deep work"), 2),
                (json!("Wind down"), 0),
                (json!("Weekend"), 0),
                (Value::Null, 0)
            ]
        );

        let home = json!([{ "property": "Situation", "op": "contains", "value": "Home" }]);
        let mut home = query("habits", home);
        home.group_by = Some(GroupBy {
            property: Some("Bundle".into()),
            hide_empty: true,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &home);
        assert_eq!(
            titles(&page),
            ["Meditate", "Workout", "Journal", "Read", "Plan the week"]
        );
        let counts: Vec<u32> = page.groups.unwrap().iter().map(|g| g.count).collect();
        assert_eq!(counts, [1, 1, 2, 1]);
    }

    #[test]
    fn a_status_shows_its_group_without_a_value_only_while_a_row_has_none_as_notion_does() {
        let (dir, mut conn) = read_only_playground();
        let mut stages = query("projects", json!([]));
        stages.group_by = Some(GroupBy {
            property: Some("Stage".into()),
            hide_empty: false,
            sort: None,
        });
        // Every project has a stage, so no empty "No Stage", while a select keeps its empty "No Bundle"
        let page = run(&mut conn, dir.path(), &stages);
        let groups = page.groups.unwrap();
        assert_eq!(groups.len(), 9);
        assert!(groups.iter().all(|g| !g.value.is_null()));
        let mut habits = query("habits", json!([]));
        habits.group_by = Some(GroupBy {
            property: Some("Bundle".into()),
            hide_empty: false,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &habits);
        assert!(page.groups.unwrap().last().unwrap().value.is_null());
    }

    #[test]
    fn sub_groups_order_each_groups_rows_and_count_them_in_and_across_the_groups() {
        let (dir, mut conn) = read_only_playground();
        let mut habits = query("habits", json!([]));
        habits.group_by = Some(GroupBy {
            property: Some("Frequency".into()),
            hide_empty: false,
            sort: None,
        });
        habits.sub_group_by = Some(GroupBy {
            property: Some("Time of Day".into()),
            hide_empty: true,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &habits);
        assert_eq!(
            titles(&page),
            [
                "Inbox zero",
                "Meditate",
                "Workout",
                "Journal",
                "Read",
                "Plan the week"
            ]
        );
        let counts = |groups: &[RowGroup]| -> Vec<(Value, u32)> {
            return groups.iter().map(|g| (g.value.clone(), g.count)).collect();
        };
        let groups = page.groups.unwrap();
        assert_eq!(
            counts(&groups),
            [(json!("Daily"), 5), (json!("Weekly"), 1), (Value::Null, 0)]
        );
        // Each group's sub-groups in option order, empty ones hidden as the sub-group asks
        assert_eq!(
            counts(groups[0].groups.as_ref().unwrap()),
            [
                (json!("Morning"), 2),
                (json!("Afternoon"), 1),
                (json!("Evening"), 2)
            ]
        );
        assert_eq!(
            counts(groups[1].groups.as_ref().unwrap()),
            [(json!("Morning"), 1)]
        );
        assert!(groups[2].groups.as_ref().unwrap().is_empty());
        // Across the groups, a board's rows
        assert_eq!(
            counts(&page.sub_groups.unwrap()),
            [
                (json!("Morning"), 3),
                (json!("Afternoon"), 1),
                (json!("Evening"), 2)
            ]
        );
    }

    #[test]
    fn a_relations_groups_show_the_names_of_the_pages_their_links_name() {
        let (dir, mut conn) = read_only_playground();
        let mut projects = query("projects", json!([]));
        projects.group_by = Some(GroupBy {
            property: Some("Goal Outcome".into()),
            hide_empty: true,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &projects);
        let groups = page.groups.unwrap();
        let squat = groups
            .iter()
            .find(|g| g.value == json!("[[goal-outcomes/squat-100-kg]]"))
            .unwrap();
        assert_eq!(squat.title.as_deref(), Some("Squat 100 kg"));
        // Rows without a link show as their property's empty group, which has no title
        assert!(groups
            .iter()
            .all(|g| g.value.is_null() == g.title.is_none()));

        let mut stages = query("projects", json!([]));
        stages.group_by = Some(GroupBy {
            property: Some("Stage".into()),
            hide_empty: true,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &stages);
        assert!(page.groups.unwrap().iter().all(|g| g.title.is_none()));
    }

    #[test]
    fn a_row_is_in_the_group_of_each_page_its_relation_shows_however_its_link_is_written() {
        let (dir, mut conn) = playground();
        for (name, links) in [
            (
                "one",
                "[\"[[Gone for good]]\", \"[[Squat 100 kg]]\", \"[[Save 5000]]\"]",
            ),
            ("two", "\"[[goal-outcomes/squat-100-kg|Squat]]\""),
            ("three", "\"[[Gone for good]]\""),
        ] {
            let text = format!("---\ntitle: {name}\nGoal Outcome: {links}\n---\n");
            fs::write(dir.path().join(format!("projects/{name}.md")), text).unwrap();
        }
        let mut projects = query("projects", json!([]));
        projects.group_by = Some(GroupBy {
            property: Some("Goal Outcome".into()),
            hide_empty: true,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &projects);
        let mut rows = page.rows.iter();
        let groups: Vec<(Option<&str>, Vec<&str>)> = page
            .groups
            .iter()
            .flatten()
            .map(|group| {
                let own = rows.by_ref().take(group.count as usize);
                return (
                    group.title.as_deref(),
                    own.map(|row| row.title.as_str()).collect(),
                );
            })
            .collect();
        let groups_of = |title: &str| -> Vec<Option<&str>> {
            let of = groups.iter().filter(|(_, rows)| rows.contains(&title));
            return of.map(|(group, _)| *group).collect();
        };
        assert_eq!(groups_of("one"), [Some("Save 5000"), Some("Squat 100 kg")]);
        assert_eq!(groups_of("two"), [Some("Squat 100 kg")]);
        assert_eq!(groups_of("three"), [None]);
        let squats = groups
            .iter()
            .filter(|(title, _)| *title == Some("Squat 100 kg"));
        assert_eq!(squats.count(), 1);
    }

    #[test]
    fn a_row_is_in_the_group_of_each_of_its_options_once() {
        let (dir, mut conn) = playground();
        for (name, tags) in [
            ("one", "[Friend, Mentor, friend]"),
            ("two", "Friend"),
            ("three", "[]"),
        ] {
            let text = format!("---\ntitle: {name}\nTags: {tags}\n---\n");
            fs::write(dir.path().join(format!("people/{name}.md")), text).unwrap();
        }
        let mut people = query("people", json!([]));
        people.group_by = Some(GroupBy {
            property: Some("Tags".into()),
            hide_empty: true,
            sort: None,
        });
        let page = run(&mut conn, dir.path(), &people);
        let mut rows = page.rows.iter();
        let mut groups_of: HashMap<&str, Vec<Value>> = HashMap::new();
        for group in page.groups.iter().flatten() {
            for row in rows.by_ref().take(group.count as usize) {
                let groups = groups_of.entry(row.title.as_str()).or_default();
                groups.push(group.value.clone());
            }
        }
        assert!(rows.next().is_none());
        assert_eq!(groups_of["one"].len(), 2);
        assert!(groups_of["one"].contains(&json!("Mentor")));
        assert_eq!(groups_of["two"], [json!("Friend")]);
        assert_eq!(groups_of["three"], [Value::Null]);
        // Each row counts once
        assert_eq!(page.matching, page.total);
    }

    #[test]
    fn an_offset_returns_a_window_of_the_same_order() {
        let (dir, mut conn) = read_only_playground();
        let mut home = query(
            "Habits",
            json!([{ "property": "Situation", "op": "contains", "value": "Home" }]),
        );
        home.group_by = Some(GroupBy {
            property: Some("Bundle".into()),
            hide_empty: true,
            sort: None,
        });
        let all = run(&mut conn, dir.path(), &home);
        home.offset = 2;
        home.limit = 2;
        let window = run(&mut conn, dir.path(), &home);
        assert_eq!(titles(&window), titles(&all)[2..4]);
        assert_eq!(window.offset, 2);
        // Counts and groups stay those of every matching row
        assert_eq!(window.matching, all.matching);
        let counts = |page: &RowPage| -> Vec<u32> {
            return page.groups.iter().flatten().map(|g| g.count).collect();
        };
        assert_eq!(counts(&window), counts(&all));
    }

    #[test]
    fn queries_asked_together_answer_as_each_asked_alone() {
        let (dir, mut conn) = read_only_playground();
        let mut column = query("habits", json!([]));
        column.group_by = Some(GroupBy {
            property: Some("Bundle".into()),
            hide_empty: false,
            sort: None,
        });
        // A board's columns, windows of one query, and another query between them
        let windows = [(0, 2), (3, 2), (1, 0), (5, 50)];
        let mut queries: Vec<RowQuery> = windows
            .iter()
            .map(|&(offset, limit)| RowQuery {
                offset,
                limit,
                ..column.clone()
            })
            .collect();
        queries.insert(2, query("projects", json!([])));
        let together = query_rows_many(&mut conn, dir.path(), &queries).unwrap();
        assert_eq!(together.len(), queries.len());
        for (asked, answer) in queries.iter().zip(&together) {
            let alone = run(&mut conn, dir.path(), asked);
            assert_eq!(titles(answer), titles(&alone));
            assert_eq!(answer.offset, alone.offset);
            assert_eq!(answer.matching, alone.matching);
        }
    }

    #[test]
    fn rows_come_in_the_order_their_created_key_says_they_were_made_which_a_created_property_shows()
    {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::create_dir_all(root.join("trips")).unwrap();
        fs::write(
            root.join("trips/database.yaml"),
            "title: Trips\nproperties:\n  - name: Made\n    type: created\n",
        )
        .unwrap();
        let page = |name: &str, created: &str| {
            let created = match created {
                "" => String::new(),
                at => format!("created: {at}\n"),
            };
            fs::write(
                root.join(format!("trips/{name}.md")),
                format!("---\ntitle: {name}\n{created}---\n"),
            )
            .unwrap();
        };
        page("Alps", "2026-03-02T09:30");
        page("Baltic", "2026-03-01");
        page("Coast", "");
        page("Delta", "not a day");
        let mut conn = open(root).unwrap();
        let trips = run(&mut conn, root, &query("trips", json!([])));
        // Rows whose `created:` says when they were made come by it, before those made by their files today
        assert_eq!(&titles(&trips)[..2], ["Baltic", "Alps"]);
        assert_eq!(row(&trips, "Alps")["Made"], json!("2026-03-02T09:30"));
        assert_eq!(row(&trips, "Baltic")["Made"], json!("2026-03-01"));
        assert_ne!(row(&trips, "Delta")["Made"], json!("not a day"));
        // A changed `created:` moves the row
        page("Alps", "2026-02-28");
        let trips = run(&mut conn, root, &query("trips", json!([])));
        assert_eq!(&titles(&trips)[..2], ["Alps", "Baltic"]);
    }

    #[test]
    fn a_date_range_matches_by_its_first_and_last_days() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::create_dir_all(root.join("trips")).unwrap();
        fs::write(
            root.join("trips/database.yaml"),
            "title: Trips\nproperties:\n  - name: When\n    type: date\n",
        )
        .unwrap();
        for (name, when) in [
            ("Alps", "2026-11-23/2026-11-29"),
            ("Baltic", "2026-11-24T00:00/2026-11-30T18:00"),
            ("Coast", "2026-11-01T09:00/2026-11-20T18:00"),
            ("Delta", "2026-11-28"),
        ] {
            fs::write(
                root.join(format!("trips/{name}.md")),
                format!("---\ntitle: {name}\nWhen: {when}\n---\n"),
            )
            .unwrap();
        }
        let mut conn = open(root).unwrap();
        // A range overlapping the days asked for matches, by its last day as well as its first
        let between = json!([{ "property": "When", "op": "between",
            "value": { "start": "2026-11-28", "end": "2026-12-01" } }]);
        let trips = run(&mut conn, root, &query("trips", between));
        assert_eq!(titles(&trips), ["Alps", "Baltic", "Delta"]);
        let late = json!([{ "property": "When", "op": "between",
            "value": { "start": "2026-11-30", "end": "2026-12-01" } }]);
        assert_eq!(
            titles(&run(&mut conn, root, &query("trips", late))),
            ["Baltic"]
        );
    }

    #[test]
    fn a_drop_reads_the_rows_a_sort_ties_and_their_order_without_one() {
        let (dir, mut conn) = read_only_playground();
        let mut ingredients = query("ingredients", json!([]));
        ingredients.sorts =
            vec![
                serde_json::from_value(json!({ "property": "Kind", "direction": "ascending" }))
                    .unwrap(),
            ];
        let placing = query_placing(&mut conn, dir.path(), &ingredients).unwrap();
        let page = run(&mut conn, dir.path(), &ingredients);
        let shown: Vec<&str> = page.rows.iter().map(|row| stem_of(&row.path)).collect();
        let placed: Vec<&str> = placing.rows.iter().map(|row| row.name.as_str()).collect();
        assert_eq!(placed, shown);
        assert_eq!(placing.names.len(), shown.len());
        let tie = |name: &str| {
            placing
                .rows
                .iter()
                .find(|row| row.name == name)
                .unwrap()
                .tie
        };
        // Oats and Noodles are both Grain, and Milk Dairy
        assert_eq!(tie("oats"), tie("noodles"));
        assert!(tie("milk") < tie("oats"));
        // Rows nothing else orders go by title, as the copy has no versions
        let fallback = |name: &str| {
            return placing
                .rows
                .iter()
                .find(|row| row.name == name)
                .unwrap()
                .fallback;
        };
        assert!(fallback("noodles") < fallback("oats"));
    }

    #[test]
    fn a_dragged_order_comes_first_in_each_group() {
        let (dir, mut conn) = read_only_playground();
        let mut projects = query("projects", json!([]));
        projects.group_by = Some(GroupBy {
            property: Some("Stage".into()),
            hide_empty: true,
            sort: None,
        });
        let by_title = run(&mut conn, dir.path(), &projects);
        let by_title = titles(&by_title);
        projects.order = Some(vec!["Race-Plan".into(), "gone".into()]);
        let dragged = run(&mut conn, dir.path(), &projects);
        let dragged = titles(&dragged);
        // Shipped holds Budget spreadsheet and Race plan; the dragged one goes first, the rest keep their order
        let shipped = |list: &[&str]| -> Vec<String> {
            return list
                .iter()
                .filter(|t| **t == "Budget spreadsheet" || **t == "Race plan")
                .map(|t| t.to_string())
                .collect();
        };
        assert_eq!(shipped(&by_title), ["Budget spreadsheet", "Race plan"]);
        assert_eq!(shipped(&dragged), ["Race plan", "Budget spreadsheet"]);
        assert_eq!(dragged.len(), by_title.len());
        // A sort comes before it
        projects.sorts =
            vec![
                serde_json::from_value(json!({ "property": "Hours", "direction": "ascending" }))
                    .unwrap(),
            ];
        let sorted = run(&mut conn, dir.path(), &projects);
        let sorted = titles(&sorted);
        assert_eq!(shipped(&sorted), ["Budget spreadsheet", "Race plan"]);
        // Rows a sort ties keep the dragged order, not their titles'
        projects.group_by = None;
        projects.sorts =
            vec![
                serde_json::from_value(json!({ "property": "Stage", "direction": "ascending" }))
                    .unwrap(),
            ];
        let tied = run(&mut conn, dir.path(), &projects);
        assert_eq!(shipped(&titles(&tied)), ["Race plan", "Budget spreadsheet"]);
        projects.order = None;
        let by_title = run(&mut conn, dir.path(), &projects);
        assert_eq!(
            shipped(&titles(&by_title)),
            ["Budget spreadsheet", "Race plan"]
        );
    }

    #[test]
    fn a_cycle_is_an_error_value() {
        let (dir, mut conn) = playground();
        fs::write(
            dir.path().join("people/database.yaml"),
            "properties:\n  - name: A\n    type: formula\n    formula: prop(\"B\") + 1\n  - name: B\n    type: formula\n    formula: prop(\"A\")\n  - name: Broken\n    type: formula\n    formula: prop(\"A\"\n",
        )
        .unwrap();
        let above = json!([{ "property": "A", "op": "above", "value": 1 }]);
        assert_eq!(
            run(&mut conn, dir.path(), &query("people", above)).matching,
            0
        );
        let page = run(&mut conn, dir.path(), &query("people", json!([])));
        assert!(page.rows[0].properties["A"]["error"].is_string());
        assert!(page.rows[0].properties["Broken"]["error"].is_string());
    }

    #[test]
    fn a_relation_sorts_by_its_pages_titles_in_order_as_notion_compares_the_whole_list() {
        let (dir, mut conn) = playground();
        let write = |path: &str, text: &str| fs::write(dir.path().join(path), text).unwrap();
        fs::create_dir_all(dir.path().join("areas")).unwrap();
        fs::create_dir_all(dir.path().join("topics")).unwrap();
        write("areas/database.yaml", "properties: []\n");
        write("areas/craft.md", "---\ntitle: Craft\n---\n");
        // Named so its link's text sorts first, while its title sorts after Craft
        write("areas/a-garden.md", "---\ntitle: Garden\n---\n");
        write(
            "topics/database.yaml",
            "properties:\n  - name: Areas\n    type: relation\n    database: areas\n",
        );
        let topic = |name: &str, areas: &str| {
            write(
                &format!("topics/{}.md", name.to_lowercase()),
                &format!("---\ntitle: {name}\n{areas}---\n"),
            );
        };
        topic(
            "Knitting",
            "Areas: [\"[[Craft]]\", \"[[areas/a-garden]]\"]\n",
        );
        topic("Woodwork", "Areas: [\"[[Craft]]\"]\n");
        topic("Pottery", "Areas: [\"[[Craft]]\"]\n");
        topic("Compost", "Areas: [\"[[areas/a-garden]]\"]\n");
        topic("Loose", "");

        let sorted = |conn: &mut Connection, direction: SortDirection| -> Vec<String> {
            let mut topics = query("topics", json!([]));
            topics.sorts = vec![Sort {
                property: Some("Areas".into()),
                direction,
            }];
            let page = run(conn, dir.path(), &topics);
            return titles(&page).into_iter().map(String::from).collect();
        };
        // Rows linking only Craft before the one linking Craft and Garden, ties in the order they were made, rows
        // without a link last
        assert_eq!(
            sorted(&mut conn, SortDirection::Ascending),
            ["Woodwork", "Pottery", "Knitting", "Compost", "Loose"]
        );
        assert_eq!(
            sorted(&mut conn, SortDirection::Descending),
            ["Compost", "Knitting", "Woodwork", "Pottery", "Loose"]
        );
    }

    #[test]
    fn a_relation_filter_matches_the_row_the_cell_shows() {
        let (dir, mut conn) = playground();
        let write = |path: &str, text: &str| fs::write(dir.path().join(path), text).unwrap();
        fs::create_dir_all(dir.path().join("team")).unwrap();
        fs::create_dir_all(dir.path().join("tasks")).unwrap();
        write("team/database.yaml", "properties: []\n");
        write("team/ada.md", "---\ntitle: Ada Lovelace\n---\n");
        // Titled as the other row's file name, so `[[ada]]` names one row by its path and this one by its title
        write("team/ada-king.md", "---\ntitle: Ada\n---\n");
        write(
            "tasks/database.yaml",
            "properties:\n  - name: Owner\n    type: relation\n    database: team\n",
        );
        write(
            "tasks/notes.md",
            "---\ntitle: Notes\nOwner: [\"[[ada]]\"]\n---\n",
        );
        write(
            "tasks/letters.md",
            "---\ntitle: Letters\nOwner: [\"[[team/ada-king]]\"]\n---\n",
        );
        write(
            "tasks/draft.md",
            "---\ntitle: Draft\nOwner: [\"[[Nobody]]\"]\n---\n",
        );

        let owned_by = |conn: &mut Connection, value: &str| -> Vec<String> {
            let filter = json!([{ "property": "Owner", "op": "contains", "value": value }]);
            let page = run(conn, dir.path(), &query("tasks", filter));
            return titles(&page).into_iter().map(String::from).collect();
        };
        let page = run(&mut conn, dir.path(), &query("tasks", json!([])));
        assert_eq!(row(&page, "Notes")["Owner"][0]["title"], "Ada Lovelace");
        // The path step decides before the title step, in the cell and in the filter alike
        assert_eq!(owned_by(&mut conn, "team/ada"), ["Notes"]);
        assert_eq!(owned_by(&mut conn, "team/ada-king"), ["Letters"]);
        assert_eq!(owned_by(&mut conn, "Ada Lovelace"), ["Notes"]);
        // A link that names no row shows nothing, so no filter matches it and its relation is empty
        assert!(owned_by(&mut conn, "nobody").is_empty());
        let empty = json!([{ "property": "Owner", "op": "is_empty" }]);
        let page = run(&mut conn, dir.path(), &query("tasks", empty));
        assert_eq!(titles(&page), ["Draft"]);
        assert_eq!(row(&page, "Draft")["Owner"], json!([]));
    }

    #[test]
    fn a_rollup_of_pages_matches_the_page_showing_the_view_and_rows_by_name() {
        let (dir, mut conn) = playground();
        let write = |path: &str, text: &str| fs::write(dir.path().join(path), text).unwrap();
        for folder in ["terms", "units", "lessons"] {
            fs::create_dir_all(dir.path().join(folder)).unwrap();
        }
        write("terms/database.yaml", "properties: []\n");
        write("terms/spring.md", "---\ntitle: Spring\n---\n");
        write("terms/autumn.md", "---\ntitle: Autumn\n---\n");
        write(
            "units/database.yaml",
            "properties:\n  - name: Term\n    type: relation\n    database: terms\n",
        );
        write(
            "units/fractions.md",
            "---\ntitle: Fractions\nTerm: [\"[[terms/spring]]\"]\n---\n",
        );
        write(
            "units/geometry.md",
            "---\ntitle: Geometry\nTerm: [\"[[Autumn]]\"]\n---\n",
        );
        write(
            "lessons/database.yaml",
            "properties:\n  - name: Unit\n    type: relation\n    database: units\n  - name: Lesson term\n    type: rollup\n    relation: Unit\n    property: Term\n    function: show\n  - name: Unit name\n    type: rollup\n    relation: Unit\n    property: title\n    function: show\n",
        );
        write(
            "lessons/halves.md",
            "---\ntitle: Halves\nUnit: [\"[[units/fractions]]\"]\n---\n",
        );
        write(
            "lessons/quarters.md",
            "---\ntitle: Quarters\nUnit: [\"[[Fractions]]\"]\n---\n",
        );
        write(
            "lessons/angles.md",
            "---\ntitle: Angles\nUnit: [\"[[units/geometry]]\"]\n---\n",
        );
        let lessons = |conn: &mut Connection, filter: Value, this: Option<&str>| -> Vec<String> {
            let mut q = query("lessons", json!([filter]));
            q.this = this.map(String::from);
            let page = run(conn, dir.path(), &q);
            return titles(&page).into_iter().map(String::from).collect();
        };
        // A rollup of the related rows' relation, shown on a term, lists the lessons of its units
        let this_term = json!({ "property": "Lesson term", "op": "contains", "value": "$this" });
        assert_eq!(
            lessons(&mut conn, this_term.clone(), Some("terms/spring.md")),
            ["Halves", "Quarters"]
        );
        assert_eq!(
            lessons(&mut conn, this_term, Some("terms/autumn.md")),
            ["Angles"]
        );
        // A row by its title, as a relation's value names it, and `is` as `contains`
        let autumn = json!({ "property": "Lesson term", "op": "is", "value": "Autumn" });
        assert_eq!(lessons(&mut conn, autumn, None), ["Angles"]);
        let not_spring =
            json!({ "property": "Lesson term", "op": "does_not_contain", "value": "terms/spring" });
        assert_eq!(lessons(&mut conn, not_spring, None), ["Angles"]);
        // A rollup of the related rows themselves
        let this_unit = json!({ "property": "Unit name", "op": "contains", "value": "$this" });
        assert_eq!(
            lessons(&mut conn, this_unit, Some("units/geometry.md")),
            ["Angles"]
        );
    }

    #[test]
    fn filters_by_a_name_with_quotes() {
        let (dir, mut conn) = playground();
        fs::write(
            dir.path().join("people/database.yaml"),
            "properties:\n  - name: 'Say \"hi\"'\n    type: text\n",
        )
        .unwrap();
        fs::write(
            dir.path().join("people/ada.md"),
            "---\ntitle: Ada\n'Say \"hi\"': hello\n---\n",
        )
        .unwrap();
        let filter = json!([{ "property": "Say \"hi\"", "op": "contains", "value": "hell" }]);
        let page = run(&mut conn, dir.path(), &query("people", filter));
        assert_eq!(titles(&page), ["Ada"]);
        assert_eq!(json_key("a.\"b"), None);
    }

    #[test]
    fn a_text_with_mentions_and_links_filters_sorts_and_computes_by_its_words() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        fs::create_dir_all(dir.path().join("log")).unwrap();
        let write = |path: &str, text: &str| fs::write(dir.path().join(path), text).unwrap();
        write(
            "log/database.yaml",
            "properties:\n  - name: Note\n    type: text\n  - name: Loud\n    type: formula\n    formula: upper(prop(\"Note\"))\n  - name: Mail\n    type: email\n",
        );
        write("ana.md", "---\ntitle: Zoe Example\n---\n");
        write("log/a.md", "---\ntitle: A\nNote: \"[[ana]] calls\"\n---\n");
        write(
            "log/b.md",
            "---\ntitle: B\nNote: Call by @2026-10-14\n---\n",
        );
        // Text as it ever was: an address, a word after `@`, brackets that close no link
        write(
            "log/c.md",
            "---\ntitle: C\nNote: \"@home, ana@example.com [[\"\nMail: ana@example.com\n---\n",
        );
        let mut conn = open(dir.path()).unwrap();
        index::refresh(&mut conn, dir.path(), None).unwrap();
        let mut found = |filters: Value| -> Vec<String> {
            let page = run(&mut conn, dir.path(), &query("log", filters));
            return titles(&page).into_iter().map(String::from).collect();
        };

        assert_eq!(
            found(json!([{"property": "Note", "op": "contains", "value": "zoe"}])),
            ["A"]
        );
        assert!(
            found(json!([{"property": "Note", "op": "contains", "value": "ana]]"}])).is_empty()
        );
        assert_eq!(
            found(json!([{"property": "Note", "op": "ends_with", "value": "by 2026-10-14"}])),
            ["B"]
        );
        assert_eq!(
            found(json!([{"property": "Note", "op": "is", "value": "@home, ana@example.com [["}])),
            ["C"]
        );

        let mut all = query("log", json!([]));
        all.sorts = vec![Sort {
            property: Some("Note".into()),
            direction: SortDirection::Descending,
        }];
        all.group_by = None;
        let page = run(&mut conn, dir.path(), &all);
        assert_eq!(titles(&page), ["A", "B", "C"]);
        assert_eq!(row(&page, "A")["Loud"], "ZOE EXAMPLE CALLS");
        assert_eq!(row(&page, "B")["Loud"], "CALL BY 2026-10-14");
        // The value itself is as the file holds it
        assert_eq!(row(&page, "A")["Note"], "[[ana]] calls");

        all.group_by = Some(GroupBy {
            property: Some("Note".into()),
            hide_empty: true,
            sort: None,
        });
        let groups: Vec<(Value, Option<String>)> = run(&mut conn, dir.path(), &all)
            .groups
            .unwrap()
            .into_iter()
            .map(|group| (group.value, group.title))
            .collect();
        assert!(groups.contains(&(json!("[[ana]] calls"), Some("Zoe Example calls".into()))));
        assert!(groups.contains(&(json!("Call by @2026-10-14"), Some("Call by Today".into()))));
        assert!(groups.contains(&(json!("@home, ana@example.com [["), None)));

        // Search reads the words, and a link's new title as soon as its page has it
        let mut search = query("log", json!([]));
        search.search = Some("zoe".into());
        assert_eq!(titles(&run(&mut conn, dir.path(), &search)), ["A"]);
        write("ana.md", "---\ntitle: Yara Example\n---\n");
        index::refresh(&mut conn, dir.path(), None).unwrap();
        assert!(run(&mut conn, dir.path(), &search).rows.is_empty());
        search.search = Some("yara".into());
        assert_eq!(titles(&run(&mut conn, dir.path(), &search)), ["A"]);
    }

    #[test]
    fn a_search_finds_rows_by_the_starts_of_words_in_titles_and_values() {
        let (dir, mut conn) = read_only_playground();
        let search = |conn: &mut Connection, text: &str| -> Vec<String> {
            let mut found = query("people", json!([]));
            found.search = Some(text.into());
            let page = run(conn, dir.path(), &found);
            return titles(&page).into_iter().map(String::from).collect();
        };
        assert_eq!(search(&mut conn, "cle"), ["Cleo Writer"]);
        // A property's value, Tags here, and every word must match
        assert_eq!(search(&mut conn, "mentor"), ["Ada Example"]);
        assert!(search(&mut conn, "mentor cleo").is_empty());
        assert_eq!(search(&mut conn, "  ").len(), 3);
    }
}
