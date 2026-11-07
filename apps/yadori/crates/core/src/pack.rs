//! Packs: versioned bundles of catalog parts, drawings, tables and rules. Port kinds and domains are data here, so a
//! pack can add any kind of connection without a code change.

use crate::analysis::{Danger, Severity};
use crate::fact::FactValue;
use crate::ids::{DomainId, PackId, PortKindId, RuleId, TableId};
use crate::part::{PartDefinition, Source};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{BTreeMap, HashMap};

pub const PACK_FORMAT: &str = "yadori.pack/1";

/// A pack after validation. This is what crosses the boundary into `analyze`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Pack {
    pub manifest: PackManifest,
    pub domains: Vec<Domain>,
    pub port_kinds: Vec<PortKind>,
    pub parts: Vec<PartDefinition>,
    pub tables: Vec<Table>,
    pub rules: Vec<Rule>,
    /// Drawings by their path in the pack, such as `art/fuse.svg`
    pub art: BTreeMap<String, String>,
    /// Markdown articles by their path in the pack, such as `guide/voltage-drop.md`. The file name is the formula or
    /// rule ID the article explains.
    #[serde(default)]
    pub guide: BTreeMap<String, String>,
    /// How facts read to a person, by their name in a part's data
    #[serde(default)]
    pub facts: BTreeMap<String, FactWording>,
    /// What a test that decides a result is called, by its ID
    #[serde(default)]
    pub tests: BTreeMap<String, String>,
    /// Everyday words a person might search for, by category or part ID
    #[serde(default)]
    pub search_words: BTreeMap<String, Vec<String>>,
    /// Behaviours that something only passes through, which have nothing to switch
    #[serde(default)]
    pub passive_behaviours: Vec<String>,
    /// How the add panel gathers categories, in an order that follows how a person thinks of the system
    #[serde(default)]
    pub catalog_groups: Vec<CatalogGroup>,
    /// Categories in the order things lie along the way a system runs, so a part given a spot lands where a person would put it
    #[serde(default)]
    pub flow_order: Vec<String>,
    /// One quiet line of what's typical, by the name of a family of versions or a category
    #[serde(default)]
    pub catalog_notes: BTreeMap<String, String>,
    /// What each kind of thing drawn with is called, and what its facts mean, by a material's `kind`
    #[serde(default)]
    pub material_kinds: BTreeMap<String, MaterialKind>,
    /// Parts a person can start their own from when what they want isn't in the catalog
    #[serde(default)]
    pub own_part_starts: Vec<OwnPartStart>,
}

/// A group of categories in the add panel. Packs with the same group name share it, and the lowest `order` comes first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CatalogGroup {
    pub name: String,
    pub order: u32,
    /// In the order they show
    pub categories: Vec<String>,
}

/// What a person's own part can be, in their words: a part of this pack with its ports and facts to start from
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OwnPartStart {
    /// The part's ID
    pub part: String,
    /// What it is, such as `DC load`
    pub label: String,
    /// What it connects with, such as `+ and −`
    pub connects: String,
}

/// How one fact reads. A fact with none reads as its own name in words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FactWording {
    /// What it's called in a panel. With none, its name in words.
    #[serde(default)]
    pub name: Option<String>,
    /// What's asked when it isn't known, as the start of a sentence ending "isn't known"
    #[serde(default)]
    pub asks: Option<String>,
    /// How a value reads, by the value as text: `lfp`, `true`
    #[serde(default)]
    pub values: BTreeMap<String, String>,
    /// For the checks and agents, and not worth a person's reading: a note on where a number came from, or a table
    #[serde(default)]
    pub is_hidden: bool,
    /// How one row of a list or record reads, with its fields in braces: `{current} A at {voltage} V`
    #[serde(default)]
    pub item: Option<String>,
    /// A person can state this one on the part, in this unit, when it's unknown: `A`
    #[serde(default)]
    pub stated_in: Option<String>,
}

/// `pack.json`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackManifest {
    pub format: String,
    pub id: PackId,
    pub version: String,
    pub name: String,
    pub licence: String,
    /// Packs whose port kinds this pack refers to
    #[serde(default)]
    pub requires: Vec<PackId>,
}

/// `port-kinds.json`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortKindsFile {
    #[serde(default)]
    pub domains: Vec<Domain>,
    #[serde(default)]
    pub kinds: Vec<PortKind>,
    /// How facts read to a person, by their name in a part's data
    #[serde(default)]
    pub facts: BTreeMap<String, FactWording>,
    /// What a test that decides a result is called, by its ID
    #[serde(default)]
    pub tests: BTreeMap<String, String>,
    /// Everyday words a person might search for, by category or part ID
    #[serde(default)]
    pub search_words: BTreeMap<String, Vec<String>>,
    /// Behaviours that something only passes through, which have nothing to switch
    #[serde(default)]
    pub passive_behaviours: Vec<String>,
    /// How the add panel gathers categories, in an order that follows how a person thinks of the system
    #[serde(default)]
    pub catalog_groups: Vec<CatalogGroup>,
    /// Categories in the order things lie along the way a system runs, so a part given a spot lands where a person would put it
    #[serde(default)]
    pub flow_order: Vec<String>,
    /// One quiet line of what's typical, by the name of a family of versions or a category
    #[serde(default)]
    pub catalog_notes: BTreeMap<String, String>,
    /// What each kind of thing drawn with is called, and what its facts mean, by a material's `kind`
    #[serde(default)]
    pub material_kinds: BTreeMap<String, MaterialKind>,
    /// Parts a person can start their own from when what they want isn't in the catalog
    #[serde(default)]
    pub own_part_starts: Vec<OwnPartStart>,
}

/// A kind of thing drawn with, in a pack's own words, so the app can talk about it for any domain
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MaterialKind {
    /// In a sentence: `cable`
    pub one: String,
    /// In a sentence: `cables`
    pub many: String,
    /// What comes before `one`, when it isn't `a`
    #[serde(default)]
    pub article: Option<String>,
    /// The fact that says how many connections one length holds, so a length with another number isn't offered first
    #[serde(default)]
    pub conductors_fact: Option<String>,
}

/// A family of connections, such as a communication bus or a diesel line
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Domain {
    pub id: DomainId,
    pub name: String,
    /// The analysis module that checks this domain. With none, or one the core doesn't have, its checks answer
    /// "not verified" and everything else works normally.
    pub analysis: Option<String>,
    /// What a person can state about this domain's connections, so the app can ask in the domain's own words
    #[serde(default)]
    pub conditions: Vec<ConditionDefinition>,
}

/// One thing a person can state about a connection, read by the domain's analysis as a fact on the run
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConditionDefinition {
    /// The fact's name on a run's conditions
    pub id: String,
    pub name: String,
    pub unit: Option<String>,
    /// What's assumed while nobody has stated it, for the person to read, or null if nothing is
    #[serde(default)]
    pub assumed: Option<String>,
    /// `choice`, `number` or `flag`
    pub input: String,
    /// It can usually be said once for a whole project, such as how warm the place is
    #[serde(default)]
    pub is_project_wide: bool,
    #[serde(default)]
    pub options: Vec<ConditionOption>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConditionOption {
    pub value: FactValue,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortKind {
    pub id: PortKindId,
    pub name: String,
    pub domain: DomainId,
    /// Kinds this one can join. One side listing the other is enough. A kind doesn't connect to itself unless it lists itself.
    #[serde(default)]
    pub connects_to: Vec<PortKindId>,
    /// Hue in degrees. The app derives every colour from it, so any pack keeps its contrast and looks like one family.
    #[serde(default)]
    pub hue: Option<u16>,
    /// `dark` or `mid`, for a kind drawn with no hue, such as a negative
    #[serde(default)]
    pub neutral: Option<String>,
    /// `solid`, `dash`, `hollow` or `multi`. Solid when left out.
    #[serde(default)]
    pub pattern: Option<String>,
    /// The name of a small glyph for this kind
    #[serde(default)]
    pub icon: Option<String>,
    /// A colour per value of one fact on the port, for a kind whose connections differ by it, such as polarity
    #[serde(default)]
    pub looks_by_fact: Option<LooksByFact>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LooksByFact {
    /// The name of the fact on the port
    pub fact: String,
    pub looks: BTreeMap<String, KindColour>,
}

/// `hue` in degrees, or `neutral` as `dark` or `mid`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KindColour {
    #[serde(default)]
    pub hue: Option<u16>,
    #[serde(default)]
    pub neutral: Option<String>,
}

/// `tables/*.json`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Table {
    pub id: TableId,
    pub name: String,
    pub source: Source,
    pub columns: Vec<TableColumn>,
    pub rows: Vec<Vec<Option<FactValue>>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableColumn {
    pub id: String,
    pub unit: Option<String>,
}

/// `rules/*.json`. A rule picks a check type and gives it parameters, a table, a severity, a source and its wording.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Rule {
    pub id: RuleId,
    #[serde(rename = "type")]
    pub check_type: String,
    pub severity: Severity,
    /// What the problem it finds can lead to, which orders findings. A rule that doesn't say counts as `failure`.
    #[serde(default)]
    pub danger: Option<Danger>,
    pub source: Source,
    pub wording: RuleWording,
    pub table: Option<TableId>,
    #[serde(default)]
    pub params: BTreeMap<String, FactValue>,
}

/// `{name}` placeholders are filled by the check type. See `docs/packs.md`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RuleWording {
    pub title: String,
    pub explanation: String,
    /// Shown when an input is missing, so the rule answers "not verified" rather than a pass
    pub not_verified: String,
    /// What to do about the problem it found, in a sentence a person can follow
    #[serde(default)]
    pub to_do: Option<String>,
}

/// The raw text of a pack's files. The host reads the folder, the core does the rest, so the desktop app, the CLI and
/// the browser share one path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackFiles {
    pub pack: String,
    pub port_kinds: String,
    #[serde(default)]
    pub parts: Vec<PackFile>,
    #[serde(default)]
    pub art: Vec<PackFile>,
    #[serde(default)]
    pub tables: Vec<PackFile>,
    #[serde(default)]
    pub rules: Vec<PackFile>,
    #[serde(default)]
    pub guide: Vec<PackFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackFile {
    /// Relative to the pack folder, such as `parts/fuse.json`
    pub path: String,
    pub text: String,
}

/// Everything available to add, over the loaded packs. When two packs define the same kind or domain the first wins;
/// `validate::validate_catalog` reports a real conflict.
pub struct Catalog<'a> {
    packs: &'a [Pack],
    port_kinds: HashMap<&'a str, &'a PortKind>,
    domains: HashMap<&'a str, &'a Domain>,
}

impl<'a> Catalog<'a> {
    pub fn new(packs: &'a [Pack]) -> Self {
        let mut port_kinds = HashMap::new();
        let mut domains = HashMap::new();
        for pack in packs {
            for kind in &pack.port_kinds {
                port_kinds.entry(kind.id.as_str()).or_insert(kind);
            }
            for domain in &pack.domains {
                domains.entry(domain.id.as_str()).or_insert(domain);
            }
        }
        return Self { packs, port_kinds, domains };
    }

    pub fn packs(&self) -> &'a [Pack] {
        return self.packs;
    }

    pub fn port_kind(&self, id: &PortKindId) -> Option<&'a PortKind> {
        return self.port_kinds.get(id.as_str()).copied();
    }

    pub fn domain(&self, id: &DomainId) -> Option<&'a Domain> {
        return self.domains.get(id.as_str()).copied();
    }

    pub fn rules(&self) -> impl Iterator<Item = &'a Rule> {
        return self.packs.iter().flat_map(|pack| pack.rules.iter());
    }

    pub fn table(&self, id: &TableId) -> Option<&'a Table> {
        return self.packs.iter().flat_map(|pack| pack.tables.iter()).find(|table| &table.id == id);
    }

    /// One side listing the other is enough
    pub fn kinds_connect(&self, a: &PortKind, b: &PortKind) -> bool {
        return a.connects_to.contains(&b.id) || b.connects_to.contains(&a.id);
    }
}
