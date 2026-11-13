//! What a case file holds: one van system, built only from real parts, and what its answer must be.

use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Case {
    pub id: String,
    /// `with`, `without`, `known-good`, `adversarial`, `missing-data` or `half-drawn`
    pub group: String,
    /// The fault pair this system belongs to. `with` and `without` share it.
    #[serde(default)]
    pub pair: Option<String>,
    #[allow(dead_code)]
    pub domain: String,
    pub title: String,
    #[serde(default)]
    #[allow(dead_code)]
    pub notes: Option<String>,
    pub system: System,
    pub expected: Expected,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct System {
    /// Placement name to catalog part ID, nothing more: no fact can be added or changed
    pub parts: BTreeMap<String, String>,
    #[serde(default)]
    pub runs: Vec<RunSpec>,
    #[serde(default)]
    pub joints: Vec<[String; 2]>,
    #[serde(default)]
    pub on: Vec<String>,
    #[serde(default)]
    pub open: Vec<String>,
    /// `placement.port` left open on purpose, each with why. Held to the rules in `the_cases_are_sound` for a known-good system.
    #[serde(default)]
    pub open_ports: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunSpec {
    pub id: String,
    pub a: String,
    pub b: String,
    /// A catalog material, or null for one not decided yet
    #[serde(default)]
    pub cable: Option<String>,
    /// Null when nothing says how long the run is
    #[serde(default)]
    pub m: Option<f64>,
    #[serde(default)]
    pub conditions: Option<Map<String, Value>>,
    /// More conductors in the same cable
    #[serde(default)]
    pub also: Vec<[String; 2]>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Expected {
    #[serde(default)]
    pub flag: Vec<Flag>,
    #[serde(default)]
    pub quiet: Vec<Quiet>,
    #[serde(default)]
    pub not_verified: Vec<Quiet>,
    #[serde(default)]
    pub numbers: Vec<NumberCheck>,
    /// A finding this system may earn that the case isn't about, on these subjects only, each with why
    #[serde(default)]
    pub tolerate: Vec<Tolerate>,
    /// `placement.port` a half-drawn system must list as not connected
    #[serde(default)]
    pub listed_open: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Flag {
    pub topic: String,
    /// The severity the source's wording supports
    pub severity: String,
    /// Other severities a reader of the same wording could defend, with the reason in `why`
    #[serde(default)]
    pub also_right: Vec<String>,
    /// The placements or runs the finding may point at. One of them must be named.
    pub on: Vec<String>,
    /// The figure at stake, which the finding must give
    #[serde(default)]
    pub value: Option<f64>,
    #[serde(default)]
    pub tol: Option<f64>,
    #[serde(default)]
    pub unit: Option<String>,
    pub why: String,
    pub source: String,
    /// Under 15 words of the source's own wording
    pub quote: String,
    /// `read`, `read-part`, `second-hand` or `derived`
    pub access: String,
}

/// A topic that must stay quiet, or must answer not verified
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Quiet {
    pub topic: String,
    #[serde(default)]
    pub on: Vec<String>,
    /// Every input is known, so "not verified" is also a wrong answer
    #[serde(default)]
    pub answered: bool,
    pub why: String,
    pub source: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NumberCheck {
    /// Runs whose readings count. A voltage drop adds up over them, a current takes the first.
    #[serde(default)]
    pub runs: Vec<String>,
    /// `placement.port`
    #[serde(default)]
    pub port: Option<String>,
    /// `voltageDrop`, `current`, `worstPressure`, `flow` or `voltage`
    pub reading: String,
    pub min: f64,
    pub max: f64,
    pub why: String,
    pub source: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Tolerate {
    pub topic: String,
    /// The placements or runs it may name. Never empty: a tolerance blind to its subject hides faults.
    pub on: Vec<String>,
    #[allow(dead_code)]
    pub why: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Topic {
    /// What the topic means, in words a person checks
    #[allow(dead_code)]
    pub what: String,
    /// The rules that would express it, written from reading each rule. Empty means no rule does, and the topic counts as missed.
    #[serde(default)]
    pub rule_ids: Vec<String>,
    /// A cable-size suggestion answering not verified on the subject run also answers this topic
    #[serde(default)]
    pub sizing_answers: bool,
    /// Why this mapping was chosen
    #[serde(default)]
    #[allow(dead_code)]
    pub note: Option<String>,
}

pub type Topics = BTreeMap<String, Topic>;
