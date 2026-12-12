//! Every write an app makes to a database's rows, a block's, a view's and a job's alike: one owner, so each is
//! checked the same way and credited to the app.
//!
//! - **Checks.** The app is allowed and on, the database is one the person connected it to, and its manifest declares
//!   the access, `update` or `create`, for the database's key. A job's run also keeps to its limits, see `jobs`.
//! - **Credit.** The write goes through `pages::apply` as the app's, an `Author::Agent` named as the app is, with the
//!   session `app:<id>`, so Changes and History show it under the app's name and mark, the person reviews and
//!   discards it there as an agent's, and it is no step of the person's Undo. See docs/decisions/apps.md.
//! - **Own writes.** It tells `apps::jobs` each file the app wrote, so a job that a database's change runs doesn't run
//!   again for its app's own write.
//!
//! It is the pages module's, after the apps module, since it writes through `pages::apply` and reads rows.

use super::apply::{self, Author, Base, Done, Op};
use crate::common::KiokuError;
use crate::modules::apps::{self, jobs};
use crate::modules::changes::agent_edits::Agent;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::files;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::path::Path;

/// The prefix of the session an app's writes are credited under, `app:<id>`, which tells an app from an agent
pub const SESSION_PREFIX: &str = "app:";

/// A write to a connected database's rows
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RowWrite {
    /// Sets values of the row `id`
    Update {
        id: String,
        #[specta(type = specta_typescript::Unknown)]
        values: Value,
    },
    /// Adds a row
    Create {
        #[specta(type = specta_typescript::Unknown)]
        values: Value,
        title: Option<String>,
    },
    /// Sets the values of the row whose property `key` has the value `values` gives it, or adds one
    Upsert {
        key: String,
        #[specta(type = specta_typescript::Unknown)]
        values: Value,
        title: Option<String>,
    },
}

/// Which database a write goes to: its key in the manifest, and for a block or view the folder it is connected to,
/// which a job's run knows from its setup
#[derive(Debug, Clone, Default, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub key: Option<String>,
    pub folder: Option<String>,
    /// What wrote it, the block's or view's label, which Changes gives as the reason
    pub from: Option<String>,
}

/// What a write did: the row's id, and whether it is new
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowWrote {
    pub id: String,
    pub created: bool,
}

/// The author the app `id`'s writes are credited to: an agent named as the app, with `reason`
pub fn author(id: &str, name: &str, reason: &str) -> Author {
    return Author::Agent {
        agent: Agent {
            name: name.to_string(),
            session: format!("{SESSION_PREFIX}{id}"),
        },
        reason: reason.to_string(),
        summary: None,
    };
}

/// Makes the app `id`'s write to a connected database's rows, for its job's run `run` or else a block's or view's,
/// through `pages::apply` credited to the app. `values` are by property name, as the window sets a cell's.
pub fn write(
    root: &Path,
    id: &str,
    run: Option<&str>,
    target: &Target,
    write: RowWrite,
) -> Result<RowWrote, KiokuError> {
    let job = match run {
        Some(run) => {
            let (app, job) = jobs::before_write(root, run)?;
            if app != id {
                return Err(KiokuError::invalid("That run is another app's"));
            }
            Some(job)
        }
        None => None,
    };
    let info = apps::info(root, id).ok_or_else(|| {
        KiokuError::not_found(format!("The workspace has no app {id} in .kioku/apps/"))
    })?;
    if !jobs::may_run(&info) {
        return Err(KiokuError::invalid(format!(
            "{} isn't allowed and on on this device, so it changes nothing",
            info.name
        )));
    }
    let manifest = info.manifest.clone().unwrap_or_default();
    let (key, folder, reason) = match &job {
        Some(name) => {
            let job = info
                .jobs
                .iter()
                .find(|j| &j.name == name)
                .ok_or_else(|| KiokuError::not_found("The job is gone"))?;
            let database = match target.key.as_deref() {
                Some(key) => job.databases.iter().find(|d| d.key == key),
                None if job.databases.len() == 1 => job.databases.first(),
                None => {
                    return Err(KiokuError::invalid(format!(
                        "This job works with several databases; name one with database: {}.",
                        job.databases
                            .iter()
                            .map(|d| format!("'{}'", d.key))
                            .collect::<Vec<_>>()
                            .join(" or ")
                    )))
                }
            }
            .ok_or_else(|| {
                KiokuError::invalid(format!(
                    "The job has no database {}",
                    target.key.as_deref().unwrap_or_default()
                ))
            })?;
            let folder = database.folder.clone().ok_or_else(|| {
                KiokuError::invalid(format!("{} isn't connected", database.label))
            })?;
            (database.key.clone(), folder, job.label.clone())
        }
        None => {
            let folder = target
                .folder
                .clone()
                .map(|f| f.trim_matches('/').to_string())
                .ok_or_else(|| KiokuError::invalid("Name the database's folder"))?;
            if !info.approval.databases.contains(&folder) {
                return Err(KiokuError::invalid(format!(
                    "The person hasn't connected {} to {folder}",
                    info.name
                )));
            }
            let key = target.key.clone().unwrap_or_default();
            let reason = target.from.clone().unwrap_or_else(|| info.name.clone());
            (key, folder, reason)
        }
    };
    let keys = kioku_format::apps::permission_keys(&manifest);
    let may = |access: &str| keys.contains(&format!("database:{key}:{access}"));
    let needs: &[&str] = match &write {
        RowWrite::Update { .. } => &["update"],
        RowWrite::Create { .. } => &["create"],
        RowWrite::Upsert { .. } => &["update", "create"],
    };
    if !needs.iter().all(|access| may(access)) {
        return Err(KiokuError::invalid(format!(
            "{} doesn't declare {} for the database \"{key}\". Add it to the permission's `can` in app.yaml.",
            info.name,
            needs.join(" and ")
        )));
    }
    let author = author(id, &info.name, &reason);
    let values = values_of(&write)?;
    let wrote = match write {
        RowWrite::Update { id: row, .. } => {
            update(root, &author, &folder, &row, values)?;
            RowWrote {
                id: row,
                created: false,
            }
        }
        RowWrite::Create { title, .. } => RowWrote {
            id: create(root, &author, &folder, title.as_deref(), values)?,
            created: true,
        },
        RowWrite::Upsert {
            key: property,
            title,
            ..
        } => {
            let value = values.get(&property).cloned().ok_or_else(|| {
                KiokuError::invalid(format!(
                    "upsert finds the row by \"{property}\", so values must hold a value for it"
                ))
            })?;
            match find(root, &folder, &property, &value)? {
                Some(row) => {
                    update(root, &author, &folder, &row, values)?;
                    RowWrote {
                        id: row,
                        created: false,
                    }
                }
                None => RowWrote {
                    id: create(root, &author, &folder, title.as_deref(), values)?,
                    created: true,
                },
            }
        }
    };
    if let Some(run) = run {
        jobs::count_write(run);
    }
    jobs::wrote(root, id, &wrote.id);
    return Ok(wrote);
}

fn values_of(write: &RowWrite) -> Result<Map<String, Value>, KiokuError> {
    let values = match write {
        RowWrite::Update { values, .. }
        | RowWrite::Create { values, .. }
        | RowWrite::Upsert { values, .. } => values,
    };
    return match values {
        Value::Object(map) => Ok(map.clone()),
        Value::Null => Ok(Map::new()),
        _ => Err(KiokuError::invalid(
            "Values are an object by property name, such as { Done: true }.",
        )),
    };
}

/// Whether `id` is a row of the database at `folder`: a page right in its folder
fn is_row_of(id: &str, folder: &str) -> bool {
    return id
        .strip_prefix(folder)
        .and_then(|rest| rest.strip_prefix('/'))
        .is_some_and(|rest| !rest.contains('/') && rest.ends_with(".md"));
}

fn update(
    root: &Path,
    author: &Author,
    folder: &str,
    id: &str,
    values: Map<String, Value>,
) -> Result<(), KiokuError> {
    if !is_row_of(id, folder) {
        return Err(KiokuError::not_found(format!(
            "\"{id}\" isn't a row of {folder}; use a row's id from rows.query."
        )));
    }
    let text = files::read(root, id)?;
    apply::apply_one(
        root,
        author,
        Op::SetProperties {
            path: id.to_string(),
            set: values,
            remove: Vec::new(),
            empty: Vec::new(),
            rename: Vec::new(),
            base: Base::Text(text),
        },
    )?;
    return Ok(());
}

fn create(
    root: &Path,
    author: &Author,
    folder: &str,
    title: Option<&str>,
    values: Map<String, Value>,
) -> Result<String, KiokuError> {
    let text = apply::with_properties("", values, &[], &[], &[]).map_err(|refusal| {
        KiokuError::invalid(crate::common::format_words::refusal(refusal, folder))
    })?;
    let op = Op::Create {
        folder: folder.to_string(),
        title: kioku_format::title::escaped(title.unwrap_or_default()),
        text,
        at: None,
        last_among: None,
        links: Vec::new(),
    };
    return match apply::apply_one(root, author, op)? {
        Done::Added(path) => Ok(path),
        _ => Err(KiokuError::from("The row wasn't made")),
    };
}

/// The row of the database at `folder` whose `property` is `value`, as a view's `is` filter finds it
fn find(
    root: &Path,
    folder: &str,
    property: &str,
    value: &Value,
) -> Result<Option<String>, KiokuError> {
    let query: RowQuery = serde_json::from_value(json!({
        "folder": folder,
        "filters": [{ "property": property, "op": "is", "value": value }],
        "sorts": [],
        "limit": 1
    }))
    .map_err(|e| KiokuError::invalid(e.to_string()))?;
    let page = query::rows(root, &query)?;
    return Ok(page.rows.into_iter().next().map(|row| row.path));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::apps::approvals;
    use crate::modules::testing::{credits_of, opened};
    use std::fs;

    const FORM: &str = "id: example.form\nname: Form\nversion: 1.0.0\ndescription: Adds rows.\napi: 1\ndatabases:\n  rows:\n    label: Rows\n    properties:\n      Done: checkbox\nblocks:\n  - name: form\n    label: Form\n    description: A form.\n    entry: form.html\n    database: rows\n    examples:\n      - \"```example.form.form@1\\n```\\n\"\npermissions:\n  - database: rows\n    can: [read, create]\n    reason: Adds a row.\n";

    #[test]
    fn credits_a_blocks_write_to_its_app_where_the_person_connected_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        opened(root);
        let folder = root.join(".kioku/apps/example.form");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("app.yaml"), FORM).unwrap();
        fs::write(folder.join("form.html"), "<p>Form</p>").unwrap();
        fs::create_dir_all(root.join("Tasks")).unwrap();
        fs::write(
            root.join("Tasks/database.yaml"),
            "properties:\n  - name: Done\n    type: checkbox\n",
        )
        .unwrap();
        let target = Target {
            key: Some("rows".into()),
            folder: Some("Tasks".into()),
            from: Some("Form".into()),
        };
        let create = || RowWrite::Create {
            values: json!({ "Done": true }),
            title: Some("Water plants".into()),
        };
        // Not before the person allowed it and connected the database
        assert!(write(root, "example.form", None, &target, create()).is_err());
        let info = apps::info(root, "example.form").unwrap();
        approvals::allow(
            root,
            "example.form",
            &info.hash,
            info.manifest.as_ref().unwrap(),
            &["Tasks".to_string()],
        )
        .unwrap();
        let made = write(root, "example.form", None, &target, create()).unwrap();
        assert!(made.created);
        assert_eq!(
            credits_of(&root.to_string_lossy(), &made.id),
            Some(vec!["Form".to_string()])
        );
        // Its manifest declares no update
        let update = RowWrite::Update {
            id: made.id.clone(),
            values: json!({ "Done": false }),
        };
        let refused = write(root, "example.form", None, &target, update).unwrap_err();
        assert!(refused.message.contains("update"), "{}", refused.message);
        // Another database than the one connected
        let elsewhere = Target {
            folder: Some("Other".into()),
            ..target.clone()
        };
        assert!(write(root, "example.form", None, &elsewhere, create()).is_err());
    }
}
