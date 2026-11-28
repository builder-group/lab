//! Database schemas from `database.yaml`, as the index needs them: property types, relations between
//! databases and the reverse sides those relations add. `src/modules/database/database.ts` reads the
//! same files for the app; see `docs/workspace-format.md` for the format.

use crate::modules::database::formula::{self, Expr};
use crate::modules::index::folders;
use crate::modules::index::{stamp_of, Stamp};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use yaml_rust2::{Yaml, YamlLoader};

pub const DATABASE_FILE: &str = "database.yaml";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StatusGroup {
    Todo,
    Doing,
    Done,
}

impl StatusGroup {
    pub fn parse(text: &str) -> Option<StatusGroup> {
        return match text {
            "todo" => Some(StatusGroup::Todo),
            "doing" => Some(StatusGroup::Doing),
            "done" => Some(StatusGroup::Done),
            _ => None,
        };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RollupFunction {
    Count,
    CountValues,
    Sum,
    Average,
    Min,
    Max,
    Checked,
    Unchecked,
    PercentChecked,
    Show,
}

impl RollupFunction {
    fn parse(text: &str) -> RollupFunction {
        return match text {
            "count_values" => RollupFunction::CountValues,
            "sum" => RollupFunction::Sum,
            "average" => RollupFunction::Average,
            "min" => RollupFunction::Min,
            "max" => RollupFunction::Max,
            "checked" => RollupFunction::Checked,
            "unchecked" => RollupFunction::Unchecked,
            "percent_checked" => RollupFunction::PercentChecked,
            "show" => RollupFunction::Show,
            _ => RollupFunction::Count,
        };
    }
}

#[derive(Debug, Clone)]
pub enum Kind {
    Text,
    Number,
    Select(Vec<String>),
    MultiSelect(Vec<String>),
    Status(Vec<(String, StatusGroup)>),
    Date,
    Checkbox,
    Url,
    Email,
    Phone,
    Created,
    Edited,
    Relation {
        /// Folder of the target database
        database: String,
        /// Name of the computed property this relation adds to the target database
        reverse: Option<String>,
        /// Links each row to the target rows whose period contains this row's date property
        match_date: Option<String>,
    },
    /// The other side of a relation declared in `database`, computed from its links
    Reverse {
        database: String,
        relation: String,
    },
    Rollup {
        relation: String,
        property: String,
        function: RollupFunction,
    },
    Formula(Result<Expr, String>),
}

impl Kind {
    /// Values the index works out instead of reading them from frontmatter
    pub fn is_computed(&self) -> bool {
        return matches!(
            self,
            Kind::Created
                | Kind::Edited
                | Kind::Relation { .. }
                | Kind::Reverse { .. }
                | Kind::Rollup { .. }
                | Kind::Formula(_)
        );
    }

    pub fn is_date(&self) -> bool {
        return matches!(self, Kind::Date | Kind::Created | Kind::Edited);
    }

    /// Option names in the order rows sort and group by
    pub fn options(&self) -> Option<Vec<String>> {
        return match self {
            Kind::Select(options) | Kind::MultiSelect(options) => Some(options.clone()),
            Kind::Status(options) => Some(options.iter().map(|(name, _)| name.clone()).collect()),
            _ => None,
        };
    }
}

#[derive(Debug, Clone)]
pub struct Property {
    pub name: String,
    pub kind: Kind,
}

#[derive(Debug, Clone, Default)]
pub struct Schema {
    pub properties: Vec<Property>,
    /// The database's `icon:`, which the sidebar and links show
    pub icon: Option<String>,
}

impl Schema {
    pub fn property(&self, name: &str) -> Option<&Property> {
        return self.properties.iter().find(|p| p.name == name);
    }
}

/// Every database in the workspace by folder, with reverse relations added to their targets
#[derive(Debug, Clone, Default)]
pub struct Schemas {
    pub databases: HashMap<String, Schema>,
}

impl Schemas {
    pub fn load(root: &Path) -> Result<Schemas, String> {
        return Schemas::load_with(root, &HashMap::new());
    }

    /// Like `load`, with `database.yaml` texts by folder in place of the files, such as ones an agent is about to write
    pub fn load_with(root: &Path, texts: &HashMap<String, String>) -> Result<Schemas, String> {
        let mut found = folders::databases(root)?;
        found.extend(
            texts
                .keys()
                .filter(|f| !found.contains(f))
                .cloned()
                .collect::<Vec<_>>(),
        );
        let mut guard = PARSED.lock().map_err(|e| e.to_string())?;
        let cache = guard
            .get_or_insert_with(HashMap::new)
            .entry(root.to_path_buf())
            .or_default();
        let mut databases = HashMap::new();
        for folder in found {
            let schema = match texts.get(&folder) {
                Some(text) => parse(text),
                None => cached_schema(cache, root, &folder),
            };
            databases.insert(folder, schema);
        }
        cache.retain(|folder, _| databases.contains_key(folder));
        let mut schemas = Schemas { databases };
        schemas.resolve();
        return Ok(schemas);
    }

    pub fn get(&self, folder: &str) -> Option<&Schema> {
        return self.databases.get(folder);
    }

    /// A database named by folder path, or by its folder name when that is unique
    pub fn find_folder(&self, name: &str) -> Option<String> {
        let name = name.trim_matches('/');
        if self.databases.contains_key(name) {
            return Some(name.to_string());
        }
        let mut matches = self
            .databases
            .keys()
            .filter(|folder| folder.rsplit('/').next() == Some(name));
        let first = matches.next()?;
        return if matches.next().is_none() {
            Some(first.clone())
        } else {
            None
        };
    }

    /// Points relations at database folders and adds each `reverse:` to the target database
    fn resolve(&mut self) {
        let mut targets: Vec<(String, usize, String)> = Vec::new();
        for (folder, schema) in &self.databases {
            for (i, property) in schema.properties.iter().enumerate() {
                if let Kind::Relation { database, .. } = &property.kind {
                    let resolved = self.find_folder(database).unwrap_or(database.clone());
                    targets.push((folder.clone(), i, resolved));
                }
            }
        }
        let mut reverse: Vec<(String, Property)> = Vec::new();
        for (folder, i, resolved) in targets {
            let Some(schema) = self.databases.get_mut(&folder) else {
                continue;
            };
            let relation = schema.properties[i].name.clone();
            if let Kind::Relation {
                database,
                reverse: reverse_name,
                ..
            } = &mut schema.properties[i].kind
            {
                *database = resolved.clone();
                if let Some(name) = reverse_name {
                    let kind = Kind::Reverse {
                        database: folder.clone(),
                        relation,
                    };
                    reverse.push((
                        resolved,
                        Property {
                            name: name.clone(),
                            kind,
                        },
                    ));
                }
            }
        }
        for (target, property) in reverse {
            if let Some(schema) = self.databases.get_mut(&target) {
                // A property declared in the target's own file wins over a computed one with its name
                if schema.property(&property.name).is_none() {
                    schema.properties.push(property);
                }
            }
        }
    }
}

// Parsed `database.yaml` files by workspace and folder, with the stamp they were read at
static PARSED: Mutex<Option<HashMap<PathBuf, HashMap<String, (Stamp, Schema)>>>> = Mutex::new(None);

/// The folder's schema, parsed again only when its `database.yaml` changed
fn cached_schema(
    cache: &mut HashMap<String, (Stamp, Schema)>,
    root: &Path,
    folder: &str,
) -> Schema {
    let path = root.join(folder).join(DATABASE_FILE);
    let stamp = fs::metadata(&path).map(|m| stamp_of(&m)).ok();
    if let (Some(stamp), Some((cached, schema))) = (stamp, cache.get(folder)) {
        if *cached == stamp && folders::is_settled(stamp) {
            return schema.clone();
        }
    }
    let schema = parse(&fs::read_to_string(&path).unwrap_or_default());
    if let Some(stamp) = stamp {
        cache.insert(folder.to_string(), (stamp, schema.clone()));
    }
    return schema;
}

/// Reads one `database.yaml`. Unknown types become text, like in the app.
pub fn parse(text: &str) -> Schema {
    let doc = YamlLoader::load_from_str(text)
        .ok()
        .and_then(|d| d.into_iter().next())
        .unwrap_or(Yaml::Null);
    let properties = match &doc["properties"] {
        Yaml::Array(items) => items
            .iter()
            .filter_map(|item| {
                let name = item["name"].as_str()?.to_string();
                let kind = parse_kind(item);
                return Some(Property { name, kind });
            })
            .collect(),
        _ => vec![],
    };
    let icon = doc["icon"]
        .as_str()
        .map(|icon| icon.trim().to_string())
        .filter(|icon| !icon.is_empty());
    return Schema { properties, icon };
}

fn parse_kind(item: &Yaml) -> Kind {
    let text = |key: &str| item[key].as_str().map(String::from);
    return match item["type"].as_str().unwrap_or("text") {
        "number" => Kind::Number,
        "select" => Kind::Select(option_names(&item["options"])),
        "multi_select" => Kind::MultiSelect(option_names(&item["options"])),
        "status" => Kind::Status(status_options(&item["options"])),
        "date" => Kind::Date,
        "checkbox" => Kind::Checkbox,
        "url" => Kind::Url,
        "email" => Kind::Email,
        "phone" => Kind::Phone,
        "created" => Kind::Created,
        "edited" => Kind::Edited,
        "relation" => Kind::Relation {
            database: text("database").unwrap_or_default(),
            reverse: text("reverse"),
            match_date: text("match_date"),
        },
        "rollup" => Kind::Rollup {
            relation: text("relation").unwrap_or_default(),
            property: text("property").unwrap_or_default(),
            function: RollupFunction::parse(item["function"].as_str().unwrap_or("count")),
        },
        "formula" => Kind::Formula(formula::parse(item["formula"].as_str().unwrap_or(""))),
        _ => Kind::Text,
    };
}

fn option_names(options: &Yaml) -> Vec<String> {
    let Yaml::Array(items) = options else {
        return vec![];
    };
    return items
        .iter()
        .filter_map(|o| match o {
            Yaml::Hash(_) => o["name"].as_str().map(String::from),
            other => scalar_text(other),
        })
        .collect();
}

fn status_options(options: &Yaml) -> Vec<(String, StatusGroup)> {
    let Yaml::Array(items) = options else {
        return vec![];
    };
    return items
        .iter()
        .filter_map(|o| {
            let name = match o {
                Yaml::Hash(_) => o["name"].as_str().map(String::from),
                other => scalar_text(other),
            }?;
            let group = o["group"]
                .as_str()
                .and_then(StatusGroup::parse)
                .unwrap_or(StatusGroup::Todo);
            return Some((name, group));
        })
        .collect();
}

fn scalar_text(value: &Yaml) -> Option<String> {
    return match value {
        Yaml::String(s) | Yaml::Real(s) => Some(s.clone()),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reverse_relations_land_on_the_target_database() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let full = dir.path().join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, text).unwrap();
        };
        write(
            "PPV/Pillars/database.yaml",
            "properties:\n  - name: Status\n    type: status\n    options:\n      - { name: Active, group: doing }\n",
        );
        write(
            "PPV/Goals/database.yaml",
            "properties:\n  - name: Pillar\n    type: relation\n    database: Pillars\n    reverse: Goals\n  - name: Tags\n    type: multi_select\n    options: [A, B]\n",
        );
        let schemas = Schemas::load(dir.path()).unwrap();
        let goals = schemas.get("PPV/Goals").unwrap();
        assert!(matches!(
            &goals.property("Pillar").unwrap().kind,
            Kind::Relation { database, .. } if database == "PPV/Pillars"
        ));
        let pillars = schemas.get("PPV/Pillars").unwrap();
        assert!(matches!(
            &pillars.property("Goals").unwrap().kind,
            Kind::Reverse { database, relation } if database == "PPV/Goals" && relation == "Pillar"
        ));
        assert!(matches!(
            &pillars.property("Status").unwrap().kind,
            Kind::Status(options) if options[0] == ("Active".to_string(), StatusGroup::Doing)
        ));
    }

    #[test]
    fn databases_added_changed_or_removed_after_a_load_are_seen() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let full = dir.path().join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, text).unwrap();
        };
        let names = |schemas: &Schemas, folder: &str| -> Vec<String> {
            return schemas.get(folder).map_or(vec![], |s| {
                return s.properties.iter().map(|p| p.name.clone()).collect();
            });
        };
        write(
            "Books/database.yaml",
            "properties:\n  - name: Rating\n    type: number\n",
        );
        write("Books/Piranesi.md", "Text\n");
        assert_eq!(
            names(&Schemas::load(dir.path()).unwrap(), "Books"),
            ["Rating"]
        );
        // Once the stamps are over a second old, loads keep what they read
        std::thread::sleep(std::time::Duration::from_millis(1100));
        Schemas::load(dir.path()).unwrap();

        write(
            "Work/Projects/database.yaml",
            "properties:\n  - name: Stage\n    type: select\n",
        );
        write(
            "Books/database.yaml",
            "properties:\n  - name: Author\n    type: text\n",
        );
        let schemas = Schemas::load(dir.path()).unwrap();
        assert_eq!(names(&schemas, "Work/Projects"), ["Stage"]);
        assert_eq!(names(&schemas, "Books"), ["Author"]);

        fs::remove_dir_all(dir.path().join("Work")).unwrap();
        assert!(Schemas::load(dir.path())
            .unwrap()
            .get("Work/Projects")
            .is_none());
    }
}
