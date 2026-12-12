//! Where rows dragged in a view land: the view's `order:` after a drop, from the rows as the view shows them
//! (`query::placing`). The list stays lean by the rule the sidebar's order keeps (`order::shortest_by`): it holds the
//! names it held, and grows only by the rows placed and those they passed, up to where the rest follow the order of
//! rows nothing else orders. One flat list serves every group, so a group's order is its rows' places in it.
//!
//! In a view with sorts the list orders only the rows a sort ties, so a drop among rows that tie with the dropped ones
//! writes the order, and one that would put them out of the sort's order breaks the sort: the person decides whether
//! to remove it. Removing it writes the rows as they showed, with the drop.

use super::query::{is_in_group, Placed, Placing};
use kioku_format::names::fold;
use kioku_format::order::{self, Child};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// Rows dropped in a view, by the rows they land between in the group they land in
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowDrop {
    /// The file names of the rows dropped, without `.md`, in the order they show
    pub moved: Vec<String>,
    /// The value of the group they land in, as the query's groups give it; `null` without one
    #[serde(default)]
    #[specta(type = specta_typescript::Unknown)]
    pub group: Value,
    /// The value of the sub-group they land in
    #[serde(default)]
    #[specta(type = specta_typescript::Unknown)]
    pub sub: Value,
    /// The row they land right after in the group, `None` at its start
    #[serde(default)]
    pub after: Option<String>,
    /// The row they land right before in the group, `None` at its end
    #[serde(default)]
    pub before: Option<String>,
    /// Takes the view's sorts away and keeps its rows as they showed, with the drop, as Notion's Remove sorting does
    #[serde(default)]
    pub unsort: bool,
}

/// What a drop writes
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Placement {
    /// The view's `order:` that shows the rows where they were dropped
    Order { order: Vec<String> },
    /// The rows would land among rows the view's sorts order differently, so the sort decides unless it goes
    BreaksSort,
}

/// The view's `order:` once `drop` lands, from `order`, the view's list as it is, and `placing`, its rows as they show
pub fn place(placing: &Placing, order: &[String], drop: &RowDrop) -> Placement {
    let rows: Vec<Child> = placing
        .names
        .iter()
        .map(|name| Child::new(name.as_str(), name.as_str()))
        .collect();
    // Names of rows that are gone, and a name twice, never stay
    let list = order::kept(order, &rows);
    let fallback: HashMap<String, i64> = placing
        .rows
        .iter()
        .map(|row| (fold(&row.name), row.fallback))
        .collect();
    let key = |name: &String| fallback.get(&fold(name)).copied().unwrap_or(i64::MAX);
    if drop.unsort {
        return Placement::Order {
            order: unsorted(placing, list, drop, key),
        };
    }
    let moved: HashSet<String> = drop.moved.iter().map(|name| fold(name)).collect();
    let cell: Vec<&Placed> = in_cell(placing, drop)
        .filter(|row| !moved.contains(&fold(&row.name)))
        .collect();
    let at = landing(&cell, drop);
    // Each row of the group with the drop, by the rows its sorts tie it with
    let tie_of = |name: &str| -> Option<i64> {
        let own = in_cell(placing, drop).find(|row| fold(&row.name) == fold(name));
        let near = [at.checked_sub(1), Some(at)].map(|i| i.and_then(|i| cell.get(i)));
        let ties: Vec<i64> = near.iter().flatten().map(|row| row.tie).collect();
        return match own {
            Some(row) => Some(row.tie),
            // A row from another group takes the tie it lands in, where its neighbors share one
            None if ties.windows(2).all(|pair| pair[0] == pair[1]) => {
                Some(ties.first().copied().unwrap_or(0))
            }
            None => None,
        };
    };
    let mut shown: Vec<(String, i64)> = Vec::with_capacity(cell.len() + drop.moved.len());
    shown.extend(cell[..at].iter().map(|row| (row.name.clone(), row.tie)));
    for name in &drop.moved {
        let Some(tie) = tie_of(name) else {
            return Placement::BreaksSort;
        };
        shown.push((name.clone(), tie));
    }
    shown.extend(cell[at..].iter().map(|row| (row.name.clone(), row.tie)));
    if shown.windows(2).any(|pair| pair[0].1 > pair[1].1) {
        return Placement::BreaksSort;
    }
    let mut next: Vec<String> = list
        .iter()
        .filter(|name| !moved.contains(&fold(name)))
        .cloned()
        .collect();
    let mut changed: Vec<i64> = shown
        .iter()
        .filter(|(name, _)| moved.contains(&fold(name)))
        .map(|(_, tie)| *tie)
        .collect();
    changed.dedup();
    for tie in changed {
        let run: Vec<String> = shown
            .iter()
            .filter(|(_, t)| *t == tie)
            .map(|(name, _)| name.clone())
            .collect();
        let has: HashSet<String> = next.iter().map(|name| fold(name)).collect();
        let listed: Vec<String> = run
            .iter()
            .filter(|name| has.contains(&fold(name)))
            .cloned()
            .collect();
        let lean = order::shortest_by(&run, &listed, key);
        next = with_run(&next, lean);
    }
    return Placement::Order { order: next };
}

/// The rows of the drop's group and sub-group, in the order they show
fn in_cell<'a>(placing: &'a Placing, drop: &'a RowDrop) -> impl Iterator<Item = &'a Placed> {
    return placing
        .rows
        .iter()
        .filter(|row| is_in_group(&row.group, &drop.group) && is_in_group(&row.sub, &drop.sub));
}

/// Where among `cell`, the group's rows without those dropped, the drop lands: after its row above, else before its
/// row below, else at the start of a group without rows
fn landing(cell: &[&Placed], drop: &RowDrop) -> usize {
    let index = |name: &Option<String>| {
        let name = fold(name.as_deref()?);
        return cell.iter().position(|row| fold(&row.name) == name);
    };
    if let Some(above) = index(&drop.after) {
        return above + 1;
    }
    if let Some(below) = index(&drop.before) {
        return below;
    }
    return if drop.after.is_some() { cell.len() } else { 0 };
}

/// The order once the view's sorts go: each group's rows as they showed with the drop, in the lean list that keeps
/// them so. Names of rows the view's filters leave out stay as they were.
fn unsorted(
    placing: &Placing,
    list: Vec<String>,
    drop: &RowDrop,
    key: impl Fn(&String) -> i64,
) -> Vec<String> {
    let shown: HashSet<String> = placing.rows.iter().map(|row| fold(&row.name)).collect();
    let mut next: Vec<String> = list
        .into_iter()
        .filter(|name| !shown.contains(&fold(name)))
        .collect();
    let moved: HashSet<String> = drop.moved.iter().map(|name| fold(name)).collect();
    // The groups in the order they show, each with its rows
    let mut cells: Vec<(&Value, &Value, Vec<&Placed>)> = Vec::new();
    for row in &placing.rows {
        match cells
            .iter_mut()
            .find(|(group, sub, _)| row.group == **group && row.sub == **sub)
        {
            Some((_, _, rows)) => rows.push(row),
            None => cells.push((&row.group, &row.sub, vec![row])),
        }
    }
    for (group, sub, rows) in cells {
        let is_drops = is_in_group(group, &drop.group) && is_in_group(sub, &drop.sub);
        let mut run: Vec<String> = rows.iter().map(|row| row.name.clone()).collect();
        if is_drops {
            let cell: Vec<&Placed> = rows
                .iter()
                .copied()
                .filter(|row| !moved.contains(&fold(&row.name)))
                .collect();
            let at = landing(&cell, drop);
            run = cell.iter().map(|row| row.name.clone()).collect();
            run.splice(at..at, drop.moved.iter().cloned());
        }
        let lean = order::shortest_by(&run, &[], &key);
        next = with_run(&next, lean);
    }
    return next;
}

/// `list` with the names of `run` in its order: those `list` has stay where they are, in the same order as in `run`,
/// and each other one goes right after the name before it in `run`, those before the first `list` has right before
/// it, and all of them last when `list` has none. So the rows of other groups keep their places.
fn with_run(list: &[String], run: &[String]) -> Vec<String> {
    let has: HashSet<String> = list.iter().map(|name| fold(name)).collect();
    let Some(first) = run.iter().position(|name| has.contains(&fold(name))) else {
        return list.iter().chain(run).cloned().collect();
    };
    let lead = &run[..first];
    let mut after: HashMap<String, Vec<&String>> = HashMap::new();
    let mut anchor = fold(&run[first]);
    for name in &run[first + 1..] {
        let folded = fold(name);
        if has.contains(&folded) {
            anchor = folded;
        } else {
            after.entry(anchor.clone()).or_default().push(name);
        }
    }
    let first = fold(&run[first]);
    let mut out = Vec::with_capacity(list.len() + run.len());
    for name in list {
        let folded = fold(name);
        if folded == first {
            out.extend(lead.iter().cloned());
        }
        out.push(name.clone());
        if let Some(names) = after.remove(&folded) {
            out.extend(names.into_iter().cloned());
        }
    }
    return out;
}

#[cfg(test)]
mod tests;
