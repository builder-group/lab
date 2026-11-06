//! What a case file holds. A case is one small system and what its answer must be, written from the sources.

use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Case {
    pub id: String,
    /// `electrical`, `water`, `gas` or `generic`
    pub domain: String,
    /// `known-good`, `known-bad`, `missing-data`, `adversarial` or `sizing`
    pub group: String,
    pub title: String,
    /// The source for every expectation that doesn't name its own
    pub source: String,
    /// `read`, `read-part`, `second-hand`, `not-read` or `derived`
    pub access: String,
    /// For the person reading the case
    #[serde(default)]
    #[allow(dead_code)]
    pub notes: Option<String>,
    pub system: System,
    pub expected: Expected,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct System {
    #[serde(default)]
    pub parts: BTreeMap<String, PartUse>,
    /// Shorthand for the commonest system: `bat` and `f` joined, then one two-core run `main` from `f` to `load`, on
    #[serde(default)]
    pub circuit: Option<Circuit>,
    #[serde(default)]
    pub runs: Vec<RunSpec>,
    /// Shorthand for an inverter's AC side: RCD if asked, breaker, one socket, and the case bonded if asked
    #[serde(default)]
    pub ac_out: Option<AcOut>,
    /// Shorthand for runs with no conditions: `[a, b, material, metres]`, named `p1`, `p2` and so on
    #[serde(default)]
    pub pipes: Vec<(String, String, String, f64)>,
    #[serde(default)]
    pub joints: Vec<[String; 2]>,
    #[serde(default)]
    pub on: Vec<String>,
    #[serde(default)]
    pub open: Vec<String>,
    /// Conditions for every run that doesn't set its own: a set name under `set`, plus any facts
    #[serde(default)]
    pub conditions: Option<Map<String, Value>>,
    /// A pack only this case loads: `{ "manifest": {...}, "portKinds": {...} }`
    #[serde(default)]
    pub extra_pack: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Circuit {
    pub bat: PartUse,
    pub f: PartUse,
    pub load: PartUse,
    pub cable: Option<String>,
    pub m: Option<f64>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub conditions: Option<Map<String, Value>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AcOut {
    pub inv: String,
    pub watts: f64,
    pub rcd: bool,
    pub bond: bool,
}

/// A template's name, or the template with changes
#[derive(Debug, Deserialize)]
#[serde(from = "PartSpec")]
pub struct PartUse {
    pub template: String,
    pub facts: Map<String, Value>,
    pub ports: BTreeMap<String, Map<String, Value>>,
    pub without_ports: Vec<String>,
}

impl From<PartSpec> for PartUse {
    fn from(spec: PartSpec) -> Self {
        return match spec {
            PartSpec::Name(template) => PartUse {
                template,
                facts: Map::new(),
                ports: BTreeMap::new(),
                without_ports: Vec::new(),
            },
            PartSpec::Changed(changed) => PartUse {
                template: changed.template,
                facts: changed.facts,
                ports: changed.ports,
                without_ports: changed.without_ports,
            },
        };
    }
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum PartSpec {
    Name(String),
    Changed(ChangedPart),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangedPart {
    #[serde(rename = "use")]
    pub template: String,
    #[serde(default)]
    pub facts: Map<String, Value>,
    /// Facts on one port, by port ID
    #[serde(default)]
    pub ports: BTreeMap<String, Map<String, Value>>,
    /// Port IDs to leave off the part
    #[serde(default)]
    pub without_ports: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunSpec {
    #[serde(default)]
    pub id: Option<String>,
    pub a: String,
    pub b: String,
    /// `h07v2-k:16`, `bare:10`, `h07v2-k:?` for an unknown size, a hose name, or null for undecided
    #[serde(default)]
    pub cable: Option<String>,
    /// Null when nothing says how long the run is
    #[serde(default)]
    pub m: Option<f64>,
    /// `confirmed` unless set
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub conditions: Option<Map<String, Value>>,
    /// More conductors in the same run: the return of a two-core cable
    #[serde(default)]
    pub also: Vec<[String; 2]>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Expected {
    #[serde(default)]
    pub flag: Vec<Flag>,
    #[serde(default)]
    pub no_flag: Vec<Quiet>,
    #[serde(default)]
    pub not_verified: Vec<Quiet>,
    #[serde(default)]
    pub not_covered: Vec<Quiet>,
    #[serde(default)]
    pub numbers: Vec<NumberCheck>,
    #[serde(default)]
    pub sizing: Vec<SizingCheck>,
    #[serde(default)]
    pub states: Vec<StateCheck>,
    /// Findings this system really earns but the case isn't about, each with why
    #[serde(default)]
    pub tolerate: Vec<Tolerate>,
    /// `errors` or `errors-and-warnings`: which unexpected findings count as false alarms. Defaults by group.
    #[serde(default)]
    pub unexpected: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Flag {
    pub topic: String,
    /// The lowest severity that's still a correct answer: `error`, `warning` or `info`
    pub min: String,
    /// The highest severity the source supports, when an `error` would overstate it
    #[serde(default)]
    pub max: Option<String>,
    /// The placement or run the finding must name
    #[serde(default)]
    pub on: Option<String>,
    pub why: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub access: Option<String>,
    /// The number the finding must decide on
    #[serde(default)]
    pub value: Option<f64>,
    #[serde(default)]
    pub tol: Option<f64>,
    /// A line in `notCovered` also answers this, and the report lists it as disclosed only
    #[serde(default)]
    pub or_not_covered: bool,
    /// A not-verified answer is also right, where the input is known to be unresolved
    #[serde(default)]
    pub or_not_verified: bool,
}

/// One topic that must stay quiet, answer not verified or be listed as not covered
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Quiet {
    pub topic: String,
    #[serde(default)]
    pub on: Option<String>,
    pub why: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub access: Option<String>,
    /// For `noFlag`: every input is known, so "not verified" is a wrong answer here too
    #[serde(default)]
    pub answered: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NumberCheck {
    #[serde(default)]
    pub run: Option<String>,
    /// `placement.port`
    #[serde(default)]
    pub port: Option<String>,
    /// A second port to take away, for the voltage across a device
    #[serde(default)]
    pub minus: Option<String>,
    /// `voltageDrop`, `current`, `worstPressure`, `flow` or `voltage`
    pub reading: String,
    pub min: f64,
    pub max: f64,
    /// Whether the reading must say it's an estimate
    #[serde(default)]
    pub estimate: Option<bool>,
    pub why: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub access: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SizingCheck {
    pub run: String,
    #[serde(default)]
    pub minimum_size: Option<f64>,
    #[serde(default)]
    pub suggested: Option<f64>,
    #[serde(default)]
    pub parallel: Option<f64>,
    #[serde(default)]
    pub fuse: Option<f64>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub hand_picked: Option<bool>,
    /// Names in `sizing.flags` or assumption IDs that must be present
    #[serde(default)]
    pub assumes: Vec<String>,
    pub why: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub access: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateCheck {
    pub placement: String,
    /// Text the device's state must hold
    #[serde(default)]
    pub state: Option<String>,
    /// The status of the placement's network
    #[serde(default)]
    pub network: Option<String>,
    pub why: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub access: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Tolerate {
    pub topic: String,
    /// For the person reading the case
    #[allow(dead_code)]
    pub why: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Topic {
    /// What the topic means, in words a person checks
    #[allow(dead_code)]
    pub what: String,
    /// Words that find it before rule IDs are mapped. Lowercase, matched in the rule ID, title and summary.
    #[serde(default)]
    pub keywords: Vec<String>,
    /// Filled after the first full run. When set, only these rule IDs count.
    #[serde(default)]
    pub rule_ids: Vec<String>,
    #[serde(default)]
    pub not_covered_ids: Vec<String>,
    /// `perTest` names that answer this topic with not verified
    #[serde(default)]
    pub sizing_tests: Vec<String>,
    /// `statuses` names that answer this topic with not verified
    #[serde(default)]
    pub sizing_statuses: Vec<String>,
    /// Overall sizing statuses that also answer this topic with not verified
    #[serde(default)]
    pub sizing_overall: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Ignored {
    /// `code` when the app is wrong, `data` when a part or rule is missing a value, `format` when the project can't say it
    pub class: String,
    pub reason: String,
    pub fix: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub units: BTreeMap<String, String>,
    /// Where one behaviour spells a fact's unit differently: a battery's capacity is in Ah, a tank's in L
    pub behaviour_units: BTreeMap<String, BTreeMap<String, String>>,
    pub condition_sets: BTreeMap<String, Map<String, Value>>,
    pub cable_types: BTreeMap<String, Map<String, Value>>,
    pub hoses: BTreeMap<String, Hose>,
    pub templates: BTreeMap<String, Template>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hose {
    pub kind: String,
    pub facts: Map<String, Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    #[serde(rename = "type")]
    pub behaviour: String,
    pub kind: String,
    pub ports: BTreeMap<String, Map<String, Value>>,
    #[serde(default)]
    pub facts: Map<String, Value>,
}
