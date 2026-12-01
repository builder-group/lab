//! `Imported from Notion.md`: what the import made, the types it inferred and what it left out

use super::super::values::{self, Inferred};
use super::{Import, Kind, RelLink};
use crate::stage::Summary as ImportSummary;

/// Unresolved links listed by name; the rest are counted
const MAX_LISTED: usize = 50;

pub fn render(import: &Import, summary: &ImportSummary, source: &str) -> String {
    let mut out = String::new();
    let date = chrono::Local::now().format("%Y-%m-%d");
    out.push_str(&format!(
        "Imported `{source}` on {date}. Notion's export has no property types, select options, views, formulas or rollups, so types are inferred from the values and computed values are left out.\n\n"
    ));
    out.push_str("| | |\n| --- | --- |\n");
    let rows = [
        ("Pages", summary.pages.to_string()),
        ("Databases", summary.databases.to_string()),
        ("Rows", summary.rows.to_string()),
        (
            "Relation links",
            format!(
                "{} resolved, {} not found",
                summary.relation_links, summary.unresolved_relation_links
            ),
        ),
        (
            "Links between pages",
            format!(
                "{} resolved, {} to pages not in the export",
                summary.page_links, summary.unresolved_page_links
            ),
        ),
        ("Embedded views", summary.views.to_string()),
        (
            "Linked views of databases not in the export, left out",
            summary.missing_views.to_string(),
        ),
        (
            "Toggles",
            toggles_note(import.stats.toggles, import.stats.kept_toggles),
        ),
        ("Attachments", summary.attachments.to_string()),
        ("Files left out", summary.skipped.to_string()),
    ];
    for (label, value) in rows {
        out.push_str(&format!("| {label} | {value} |\n"));
    }

    out.push_str("\n## Databases\n\n");
    let mut databases: Vec<usize> = (0..import.databases.len()).collect();
    databases.sort_by_key(|d| import.databases[*d].folder.to_lowercase());
    let mut dropped = Vec::new();
    let mut statuses = Vec::new();
    for d in databases {
        let database = &import.databases[d];
        out.push_str(&format!("### {}\n\n", database.folder));
        let missing = database.csv_rows.saturating_sub(database.rows.len());
        out.push_str(&format!("{} rows", database.rows.len()));
        if missing > 0 {
            out.push_str(&format!(
                ", and {missing} in Notion's CSV without a page in the export"
            ));
        }
        out.push_str(".\n\n");
        if database.properties.is_empty() {
            continue;
        }
        out.push_str("| Property | Type | Notes |\n| --- | --- | --- |\n");
        for prop in &database.properties {
            let (kind, notes) = match &prop.kind {
                Kind::Value(inferred) => {
                    let notes = match inferred {
                        Inferred::Select(options) | Inferred::MultiSelect(options) => {
                            if matches!(inferred, Inferred::Select(_))
                                && values::looks_like_status(&prop.name, options)
                            {
                                statuses.push(format!("{} → {}", database.folder, prop.name));
                            }
                            format!("{} options", options.len())
                        }
                        _ => String::new(),
                    };
                    (inferred.type_name().to_string(), notes)
                }
                Kind::Relation { target, reverse } => {
                    let unresolved = database
                        .rows
                        .iter()
                        .flat_map(|r| {
                            import.pages[*r]
                                .relations
                                .get(&prop.source)
                                .into_iter()
                                .flatten()
                        })
                        .filter(|l| matches!(l, RelLink::Unresolved(_)))
                        .count();
                    let mut notes = format!("to {}", import.databases[*target].folder);
                    if let Some(reverse) = reverse {
                        notes.push_str(&format!(", other side: {reverse}"));
                    }
                    if unresolved > 0 {
                        notes.push_str(&format!(", {unresolved} links not found"));
                    }
                    ("relation".to_string(), notes)
                }
                Kind::ReverseOf {
                    database: from,
                    property,
                } => (
                    "reverse".to_string(),
                    format!(
                        "other side of {} in {}, computed",
                        property, import.databases[*from].folder
                    ),
                ),
                Kind::Dropped(reason) => {
                    dropped.push(format!("{} → {}: {reason}", database.folder, prop.source));
                    ("left out".to_string(), reason.to_string())
                }
            };
            out.push_str(&format!(
                "| {} | {kind} | {} |\n",
                cell(&prop.name),
                cell(&notes)
            ));
        }
        out.push('\n');
    }

    if !statuses.is_empty() {
        out.push_str("## Possibly status properties\n\nNotion's status properties export like selects, so these are selects. Change `type: select` to `type: status` in `database.yaml` and give each option a `group` to use status groups.\n\n");
        for status in &statuses {
            out.push_str(&format!("- {status}\n"));
        }
        out.push('\n');
    }
    if !dropped.is_empty() {
        out.push_str("## Left-out properties\n\n");
        for line in &dropped {
            out.push_str(&format!("- {line}\n"));
        }
        out.push('\n');
    }

    // Links of stored relations; the other sides are worked out from them
    let unresolved: Vec<String> = import
        .databases
        .iter()
        .flat_map(|d| {
            let stored: Vec<&str> = d
                .properties
                .iter()
                .filter(|p| matches!(p.kind, Kind::Relation { .. }))
                .map(|p| p.source.as_str())
                .collect();
            return d.rows.iter().flat_map(move |r| {
                let relations = &import.pages[*r].relations;
                return stored
                    .clone()
                    .into_iter()
                    .flat_map(move |s| relations.get(s).into_iter().flatten());
            });
        })
        .filter_map(|l| match l {
            RelLink::Unresolved(title) => Some(title.clone()),
            RelLink::Row(_) => None,
        })
        .collect();
    if !unresolved.is_empty() {
        out.push_str("## Relation links not found\n\nThese link pages that aren't rows of the relation's database in the export. They stay as links by title.\n\n");
        for title in unresolved.iter().take(MAX_LISTED) {
            out.push_str(&format!("- {}\n", cell(title)));
        }
        if unresolved.len() > MAX_LISTED {
            out.push_str(&format!("- and {} more\n", unresolved.len() - MAX_LISTED));
        }
        out.push('\n');
    }

    // Kioku and Finder hide names starting with a dot, so those pages got a name without it
    let renamed: Vec<String> = import
        .pages
        .iter()
        .filter(|p| p.title.starts_with('.'))
        .filter_map(|p| {
            let out = p.out.as_deref()?;
            return Some(format!("{} is [[{out}]]", cell(&p.title)));
        })
        .collect();
    if !renamed.is_empty() {
        out.push_str("## Renamed pages\n\nNames starting with a dot are hidden, so these pages have one without it.\n\n");
        for line in renamed.iter().take(MAX_LISTED) {
            out.push_str(&format!("- {line}\n"));
        }
        if renamed.len() > MAX_LISTED {
            out.push_str(&format!("- and {} more\n", renamed.len() - MAX_LISTED));
        }
        out.push('\n');
    }

    if !import.skipped.is_empty() {
        out.push_str("## Files left out\n\n");
        let mut by_reason: Vec<(&str, usize)> = Vec::new();
        for (_, reason) in &import.skipped {
            match by_reason.iter_mut().find(|(r, _)| r == reason) {
                Some((_, n)) => *n += 1,
                None => by_reason.push((reason, 1)),
            }
        }
        for (reason, n) in by_reason {
            out.push_str(&format!("- {n} × {reason}\n"));
        }
        out.push('\n');
    }

    out.push_str("## Good to know\n\n");
    out.push_str("- A page with children is `Name.md` with its children and attachments in the folder `Name/` beside it. A page that held only a database became that database, with its text in `Name.md` beside the folder.\n");
    out.push_str("- Two-way relations are stored on the side with fewer links per row; the other side is computed with `reverse:`.\n");
    out.push_str("- Embedded views (` ```kioku-view ` blocks) show the database Notion's linked view showed. Notion's export names the properties a view filtered by, but not how, so a filter is only added when it is a relation to the page showing the view.\n");
    out.push_str(
        "- Formulas and rollups that exported as plain values were imported as those values.\n",
    );
    return out;
}

/// Notion's export writes a toggle like a bullet, see `toggles.rs`, so only some can be told apart
fn toggles_note(restored: usize, kept: usize) -> String {
    let mut note = format!(
        "{restored}: those holding a list first. Notion's export writes other toggles like bullets, so they stay bullets."
    );
    if kept > 0 {
        note.push_str(&format!(
            " {kept} more stay bullets, since their pages couldn't be written with them safely."
        ));
    }
    return note;
}

fn cell(text: &str) -> String {
    return text.replace('|', "\\|").replace('\n', " ");
}
