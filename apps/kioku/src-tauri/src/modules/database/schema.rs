//! Database schemas as the index needs them: property types, relations between databases and the reverse sides
//! those relations add. They are made from `definition.rs`, the one reader of `database.yaml`, and kept per
//! workspace until a file changes; see section 7 of `crates/kioku-format/SPEC.md` for the format.

use crate::common::KiokuError;
use crate::environment::workspace;
use crate::modules::apps;
use crate::modules::database::definition::{self, DatabaseProperty, Definition, PropertyType};
use crate::modules::database::formula::{self, Expr};
use crate::modules::files::fresh::{self, Pending, Reader};
use crate::modules::index::folders;
use crate::modules::index::{stamp_of, Stamp};
use kioku_format::names::database_file;
use kioku_format::title::{self, Days};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub use kioku_format::database::StatusGroup;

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
    pub fn parse(text: &str) -> RollupFunction {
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
    Files,
    Created,
    Edited,
    Relation {
        /// Folder of the target database
        database: String,
        /// Name of the computed property this relation adds to the target database
        reverse: Option<String>,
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

    /// The option a new row starts at, as Notion's: a status's first of To-do, or its first without one
    pub fn starts_as(&self) -> Option<&str> {
        let Kind::Status(options) = self else {
            return None;
        };
        let todo = options
            .iter()
            .find(|(_, group)| *group == StatusGroup::Todo);
        return todo.or(options.first()).map(|(name, _)| name.as_str());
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
    /// Its title as `title:` of its `database.yaml` holds it, else its folder's name
    pub written_title: String,
    /// Its title in words, its days as written and its links by their label or target, see `pages::shown` for the
    /// titles of the pages they name
    pub title: String,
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
    /// The workspace they were read in, which a view's layout from an app is looked up in
    root: Option<PathBuf>,
    /// Each database's file as read, before reverse sides were added
    definitions: HashMap<String, Arc<Definition>>,
}

/// The one folder of `found`, `None` for none or several
fn only<'a>(mut found: impl Iterator<Item = &'a String>) -> Option<String> {
    let first = found.next()?;
    return found.next().is_none().then(|| first.clone());
}

/// The refusal of a database by the name it was asked for
pub fn not_a_database(name: &str) -> KiokuError {
    let name = name.trim_matches('/');
    return KiokuError::not_found(format!("{name} isn't a database"));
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
        // A load with texts in place of files leaves what the watcher named to the next load, which keeps what
        // it reads
        let pending = if texts.is_empty() {
            fresh::take(root, Reader::Schemas)
        } else {
            None
        };
        let parsed = workspace::get(root).state::<Parsed>();
        let mut guard = parsed.0.lock().map_err(|e| e.to_string())?;
        let cache = &mut *guard;
        let mut databases = HashMap::new();
        let mut definitions = HashMap::new();
        for folder in found {
            let entry = match texts.get(&folder) {
                Some(text) => Entry::new(definition::parse(text), &folder),
                None => cached(cache, root, &folder, pending.as_ref()),
            };
            databases.insert(folder.clone(), entry.schema);
            definitions.insert(folder, entry.definition);
        }
        cache.retain(|folder, _| databases.contains_key(folder));
        let mut schemas = Schemas {
            databases,
            root: Some(root.to_path_buf()),
            definitions,
        };
        schemas.resolve();
        return Ok(schemas);
    }

    /// Whether an installed app makes the view layout `name`, such as `acme.map.places`, see `apps::declares_layout`
    pub fn has_app_layout(&self, name: &str) -> bool {
        return self
            .root
            .as_deref()
            .is_some_and(|root| apps::declares_layout(root, name));
    }

    /// The database's file as read, before other databases added their reverse sides
    pub fn definition(&self, folder: &str) -> Option<Arc<Definition>> {
        return self.definitions.get(folder).cloned();
    }

    /// Every database folder, sorted
    pub fn folders(&self) -> Vec<String> {
        let mut folders: Vec<String> = self.databases.keys().cloned().collect();
        folders.sort();
        return folders;
    }

    /// The page links in the databases' titles, each as its database's folder and its target
    pub fn title_links(&self) -> impl Iterator<Item = (&str, String)> {
        return self.databases.iter().flat_map(|(folder, schema)| {
            let targets = title::link_targets(&schema.written_title);
            return targets
                .into_iter()
                .map(move |target| (folder.as_str(), target));
        });
    }

    pub fn get(&self, folder: &str) -> Option<&Schema> {
        return self.databases.get(folder);
    }

    /// The database at `folder`, for what can't go on without it
    pub fn require(&self, folder: &str) -> Result<&Schema, KiokuError> {
        return self.get(folder).ok_or_else(|| not_a_database(folder));
    }

    /// A database named by its folder's path, as a view's `database:` names it, or by its folder's name when only one
    /// database has it, compared as names (`kioku_format::links`)
    pub fn find_folder(&self, name: &str) -> Option<String> {
        use kioku_format::names::{name_of, same};
        let name = name.trim_matches('/');
        if let Some(folder) = self.databases.keys().find(|folder| same(folder, name)) {
            return Some(folder.clone());
        }
        return only(self.databases.keys().filter(|f| same(name_of(f), name)));
    }

    /// What a file Kioku writes names the database `name` by: its folder's path, or `name` when it names none
    pub fn written_folder(&self, name: &str) -> String {
        return self.find_folder(name).unwrap_or_else(|| name.to_string());
    }

    /// `find_folder`, or the one database titled `name`, for an agent's question. Files name a database by its folder
    /// alone, which a rename follows.
    pub fn find_asked(&self, name: &str) -> Option<String> {
        return self.find_folder(name).or_else(|| {
            let titled = self.databases.iter();
            let titled = titled.filter(|(_, s)| kioku_format::names::same(&s.title, name));
            return only(titled.map(|(folder, _)| folder));
        });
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
        // The databases come in the map's order, which changes between loads; reverse sides keep one order, by the
        // linking database's folder, then its property's place
        targets.sort();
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

// Parsed `database.yaml` files by folder, with the stamp they were read at, kept in the workspace's entry of the
// registry
#[derive(Default)]
struct Parsed(Mutex<HashMap<String, (Option<Stamp>, Entry)>>);

#[derive(Clone)]
struct Entry {
    definition: Arc<Definition>,
    schema: Schema,
}

impl Entry {
    fn new(definition: Definition, folder: &str) -> Entry {
        let schema = from_definition(&definition, folder);
        return Entry {
            definition: Arc::new(definition),
            schema,
        };
    }
}

/// The folder's file, read again only when it changed: while a watcher follows the workspace, once it named the
/// file or a folder above it; otherwise once its stamp changed
fn cached(
    cache: &mut HashMap<String, (Option<Stamp>, Entry)>,
    root: &Path,
    folder: &str,
    pending: Option<&Pending>,
) -> Entry {
    if let (Some(pending), Some((_, entry))) = (pending, cache.get(folder)) {
        if !pending.all && !touches(pending, folder) {
            return entry.clone();
        }
    }
    let path = root.join(database_file(folder));
    let stamp = fs::metadata(&path).map(|m| stamp_of(&m)).ok();
    if let (Some(stamp), Some((Some(cached), entry))) = (stamp, cache.get(folder)) {
        if *cached == stamp && folders::is_settled(stamp) {
            return entry.clone();
        }
    }
    let entry = Entry::new(
        definition::parse(&fs::read_to_string(&path).unwrap_or_default()),
        folder,
    );
    cache.insert(folder.to_string(), (stamp, entry.clone()));
    return entry;
}

/// Whether the watcher named the folder's `database.yaml`, the folder or a folder above it
fn touches(pending: &Pending, folder: &str) -> bool {
    let file = database_file(folder);
    return pending.paths.iter().any(|path| {
        return path.is_empty()
            || *path == file
            || path == folder
            || folder.starts_with(&format!("{path}/"));
    });
}

/// Reads one `database.yaml` as the index needs it
#[cfg(test)]
pub fn parse(text: &str) -> Schema {
    return from_definition(&definition::parse(text), "");
}

fn from_definition(definition: &Definition, folder: &str) -> Schema {
    let properties = definition
        .properties
        .iter()
        .map(|p| Property {
            name: p.name.clone(),
            kind: kind_of(p),
        })
        .collect();
    let written_title = definition
        .title
        .clone()
        .unwrap_or_else(|| title::escaped(kioku_format::names::name_of(folder)));
    return Schema {
        properties,
        icon: definition.icon.clone(),
        title: title::words_alone(&written_title, Days::Written),
        written_title,
    };
}

fn kind_of(p: &DatabaseProperty) -> Kind {
    let options = || p.options.clone().unwrap_or_default();
    let text = |value: &Option<String>| value.clone().unwrap_or_default();
    return match p.kind {
        PropertyType::Text => Kind::Text,
        PropertyType::Number => Kind::Number,
        PropertyType::Select => Kind::Select(options()),
        PropertyType::MultiSelect => Kind::MultiSelect(options()),
        PropertyType::Status => Kind::Status(
            options()
                .into_iter()
                .map(|name| {
                    let group = p
                        .groups
                        .as_ref()
                        .and_then(|g| g.get(&name).copied())
                        .unwrap_or(StatusGroup::Todo);
                    return (name, group);
                })
                .collect(),
        ),
        PropertyType::Date => Kind::Date,
        PropertyType::Checkbox => Kind::Checkbox,
        PropertyType::Url => Kind::Url,
        PropertyType::Email => Kind::Email,
        PropertyType::Phone => Kind::Phone,
        PropertyType::Files => Kind::Files,
        PropertyType::Created => Kind::Created,
        PropertyType::Edited => Kind::Edited,
        PropertyType::Relation => Kind::Relation {
            database: text(&p.database),
            reverse: p.reverse.clone(),
        },
        PropertyType::Rollup => Kind::Rollup {
            relation: text(&p.relation),
            property: text(&p.property),
            function: RollupFunction::parse(p.function.as_deref().unwrap_or("count")),
        },
        PropertyType::Formula => Kind::Formula(formula::parse(p.formula.as_deref().unwrap_or(""))),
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
    fn reverse_sides_keep_one_order_across_loads() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let full = dir.path().join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, text).unwrap();
        };
        write(
            "Weeks/database.yaml",
            "properties:\n  - name: Focus\n    type: text\n",
        );
        for name in ["Days", "Tracking", "Notes", "Workouts", "Meals"] {
            write(
                &format!("{name}/database.yaml"),
                &format!("properties:\n  - name: Week\n    type: relation\n    database: Weeks\n    reverse: {name}\n"),
            );
        }
        let names = || -> Vec<String> {
            let schemas = Schemas::load(dir.path()).unwrap();
            return schemas
                .get("Weeks")
                .unwrap()
                .properties
                .iter()
                .map(|p| p.name.clone())
                .collect();
        };
        let first = names();
        assert_eq!(
            first,
            ["Focus", "Days", "Meals", "Notes", "Tracking", "Workouts"]
        );
        for _ in 0..10 {
            assert_eq!(names(), first);
        }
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

    // A stamp can't be made old: setting a file's mtime renews its ctime, which the stamp holds too. So the cache is
    // given the stamps a load would have kept.
    #[test]
    fn a_cached_file_is_read_again_when_its_stamp_changed_or_is_too_new_to_trust() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let file = root.join("Books/database.yaml");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "properties:\n  - name: Author\n    type: text\n").unwrap();
        let stale = || {
            Entry::new(
                definition::parse("properties:\n  - name: Rating\n"),
                "Books",
            )
        };
        let names = |entry: &Entry| -> Vec<String> {
            return entry
                .schema
                .properties
                .iter()
                .map(|p| p.name.clone())
                .collect();
        };
        let now = stamp_of(&fs::metadata(&file).unwrap());

        // Read at a settled stamp the file no longer has, as after an edit since
        let settled = (now.0 - 10_000_000_000, now.1 - 10_000_000_000, now.2);
        let mut cache = HashMap::from([("Books".to_string(), (Some(settled), stale()))]);
        assert_eq!(names(&cached(&mut cache, root, "Books", None)), ["Author"]);
        assert_eq!(cache["Books"].0, Some(now));

        // Read at the stamp the file still has, but within a second, when a second write could keep it. A machine so
        // loaded that the second passed has nothing to check.
        let mut cache = HashMap::from([("Books".to_string(), (Some(now), stale()))]);
        let read = names(&cached(&mut cache, root, "Books", None));
        if !folders::is_settled(now) {
            assert_eq!(read, ["Author"]);
        }
    }

    #[test]
    fn while_watched_a_file_is_read_again_once_it_is_named() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let file = root.join("Books/database.yaml");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "properties:\n  - name: Rating\n").unwrap();
        let first = |root: &Path| {
            let schemas = Schemas::load(root).unwrap();
            return schemas.get("Books").unwrap().properties[0].name.clone();
        };
        fresh::watch_started(root);
        assert_eq!(first(root), "Rating");

        // Not named yet, so the file isn't even looked at
        fs::write(&file, "properties:\n  - name: Score\n").unwrap();
        assert_eq!(first(root), "Rating");
        fresh::changed(root, &["Books/database.yaml".to_string()]);
        assert_eq!(first(root), "Score");
        fresh::watch_stopped(root);
    }
}
