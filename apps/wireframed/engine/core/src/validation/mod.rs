//! Validation: options, the run around the rules, and the rules in `rules::RULES`, which is sorted by id, the order they run in.

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::component_checks::{NodeFacts, node_facts, system_voltage};
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::view_cache::{self, ViewCache};
use crate::diagram_cache::{DiagramView, is_plain_ground_link};
use crate::memo::FxHashMap;
use crate::position_names::{mentions_positions, rename_value};
use crate::session::Session;
use crate::tables::validation_rules::{VALIDATION_RULES, ValidationRule};
use crate::wire_sizing::evaluate::{SizingSettings, WireSizing, size_wire_within};
use crate::wire_sizing::{BufferArgs, SizingBuffers};

pub mod cable_rules;
pub mod facts;
pub mod issue;
pub mod paths;
pub mod rules;

use issue::{Issue, covered_by, key_part};

/// What `run_validation` takes. Anything unset has the app's defaults, and unknown fields are ignored. The name is what a
/// malformed-options message calls it.
#[derive(Clone, Debug, Deserialize)]
pub struct ValidationArgs {
	#[serde(rename = "systemVoltage", default = "default_system_voltage")]
	pub system_voltage: f64,
	#[serde(rename = "temperatureRating", default = "default_temperature_rating")]
	pub temperature_rating: u32,
	#[serde(rename = "allowedVoltageDrop", default = "default_voltage_drop")]
	pub allowed_voltage_drop: f64,
	#[serde(rename = "preferredUnit", default)]
	pub preferred_unit: Option<String>,
	#[serde(rename = "installationStandard", default)]
	pub installation_standard: Option<String>,
	#[serde(rename = "defaultAmbientTempC", default)]
	pub default_ambient_temp_c: Option<f64>,
	#[serde(rename = "defaultGroupedCircuits", default)]
	pub default_grouped_circuits: Option<f64>,
	#[serde(rename = "defaultInstallationMethod", default)]
	pub default_installation_method: Option<String>,
	#[serde(rename = "siteMinTempC", default)]
	pub site_min_temp_c: Option<f64>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
	#[serde(rename = "dismissedInstanceKeys", default)]
	pub dismissed_instance_keys: Vec<String>,
	#[serde(rename = "dedupeOverlaps", default)]
	pub dedupe_overlaps: bool,
}

fn default_system_voltage() -> f64 {
	12.0
}

fn default_temperature_rating() -> u32 {
	90
}

fn default_voltage_drop() -> f64 {
	3.0
}

impl ValidationArgs {
	pub fn parse(options_json: &str) -> Result<ValidationArgs, String> {
		serde_json::from_str(options_json).map_err(|error| format!("run_validation: malformed JSON: {error}"))
	}

	/// The installation standard in lower case, with the default standard for unset.
	pub fn standard_id(&self) -> String {
		self.installation_standard.as_deref().unwrap_or(crate::wire_sizing::standard_or_default(None).id).to_lowercase()
	}
}

/// What every rule reads: the working diagram and the options, and what's worked out from them once per run.
pub struct Context<'a> {
	pub nodes: &'a [DiagramNode],
	pub wires: &'a [Wire],
	pub options: &'a ValidationArgs,
	/// The first node with each id, as the run looks them up.
	positions: FxHashMap<&'a str, usize>,
	facts: Vec<OnceCell<NodeFacts>>,
	system_voltage: OnceCell<f64>,
	/// The view electrical questions see.
	electrical: DiagramView<'a>,
	/// That view's own cache for this run, opened to size a wire.
	electrical_cache: Rc<ViewCache<'a>>,
	buffers: OnceCell<SizingBuffers>,
	/// What each wire comes to under the run's settings, and under plain ones. Sizing is the slowest thing rules do.
	sizings: Vec<OnceCell<WireSizing>>,
	plain_sizings: Vec<OnceCell<WireSizing>>,
}

impl<'a> Context<'a> {
	pub fn new(session: &'a Session, options: &'a ValidationArgs) -> Context<'a> {
		let working = session.working();
		let (nodes, wires) = (working.nodes.as_slice(), working.wires.as_slice());
		let mut positions = FxHashMap::default();
		for (position, node) in nodes.iter().enumerate() {
			positions.entry(node.id.as_str()).or_insert(position);
		}
		let empty_cells = |count: usize| (0..count).map(|_| OnceCell::new()).collect::<Vec<_>>();
		Context {
			nodes,
			wires,
			options,
			positions,
			facts: (0..nodes.len()).map(|_| OnceCell::new()).collect(),
			system_voltage: OnceCell::new(),
			electrical: session.electrical(),
			electrical_cache: view_cache::new_cache(session.electrical()),
			buffers: OnceCell::new(),
			sizings: empty_cells(wires.len()),
			plain_sizings: empty_cells(wires.len()),
		}
	}

	pub fn view(&self) -> DiagramView<'a> {
		DiagramView { nodes: self.nodes, wires: self.wires }
	}

	pub fn node(&self, id: &str) -> Option<&'a DiagramNode> {
		self.positions.get(id).map(|position| &self.nodes[*position])
	}

	/// Where the first node with this id comes in the diagram.
	pub fn position(&self, id: &str) -> Option<usize> {
		self.positions.get(id).copied()
	}

	/// A node's facts, computed at most once per run. `node` is one of this diagram's.
	pub fn facts(&self, node: &DiagramNode) -> &NodeFacts {
		let position = (node as *const DiagramNode as usize - self.nodes.as_ptr() as usize) / std::mem::size_of::<DiagramNode>();
		self.facts[position].get_or_init(|| node_facts(node))
	}

	pub fn nodes_where(&self, test: impl Fn(&NodeFacts) -> bool) -> Vec<&'a DiagramNode> {
		self.nodes.iter().filter(|node| test(self.facts(node))).collect()
	}

	pub fn system_voltage(&self) -> f64 {
		*self.system_voltage.get_or_init(|| system_voltage(self.view()))
	}

	/// Whether the run's sizes read in mm².
	pub fn metric(&self) -> bool {
		self.options.preferred_unit.as_deref() != Some("AWG")
	}

	fn settings(&self) -> SizingSettings {
		SizingSettings {
			system_voltage: self.options.system_voltage,
			temperature_rating: self.options.temperature_rating,
			allowed_voltage_drop: self.options.allowed_voltage_drop,
			metric: self.metric(),
			standard: self.options.installation_standard.clone(),
			default_ambient_c: self.options.default_ambient_temp_c,
			default_grouped: self.options.default_grouped_circuits,
			default_method: self.options.default_installation_method.clone(),
		}
	}

	/// The run's settings with nothing about where the cable runs, and the units a wire states for itself.
	fn plain_settings(&self, wire: &Wire) -> SizingSettings {
		let metric = match wire.wire_size_unit.as_deref() {
			Some("AWG") => false,
			Some("mm2") => true,
			_ => self.metric(),
		};
		SizingSettings { metric, standard: None, default_ambient_c: None, default_grouped: None, default_method: None, ..self.settings() }
	}

	fn size(&self, wire: &Wire, settings: &SizingSettings) -> WireSizing {
		let view = if is_plain_ground_link(self.nodes, wire) { self.view() } else { self.electrical };
		let buffers = self.buffers.get_or_init(|| SizingBuffers::from_args(self.options.buffers.as_ref()));
		if is_plain_ground_link(self.nodes, wire) {
			return size_wire_within(wire, view, settings, buffers);
		}
		view_cache::open(&self.electrical_cache, || size_wire_within(wire, view, settings, buffers))
	}

	/// Where a wire of this diagram comes in it.
	fn wire_position(&self, wire: &Wire) -> usize {
		(wire as *const Wire as usize - self.wires.as_ptr() as usize) / std::mem::size_of::<Wire>()
	}

	/// What sizing makes of one of this diagram's wires, under the run's settings. Computed at most once per run.
	pub fn sizing_of(&self, wire: &Wire) -> &WireSizing {
		self.sizings[self.wire_position(wire)].get_or_init(|| self.size(wire, &self.settings()))
	}

	/// The same with `plain_settings`, for comparing a wire with its fuse.
	pub fn plain_sizing_of(&self, wire: &Wire) -> &WireSizing {
		self.plain_sizings[self.wire_position(wire)].get_or_init(|| self.size(wire, &self.plain_settings(wire)))
	}

	/// What each conductor would come to if this wire were split, as if already in no parallel group.
	pub fn size_as_parallel(&self, wire: &Wire, conductors: u32) -> Option<f64> {
		let mut split = wire.clone();
		split.parallel_count = Some(f64::from(conductors));
		split.extra.remove("parallelGroupId");
		self.size(&split, &self.settings()).sizing.suggested_size
	}
}

/// All that's done to what the rules found.
pub fn finish(issues: Vec<Issue>, options: &ValidationArgs) -> Vec<Issue> {
	apply_options(number_and_cover(issues), options)
}

/// Numbers issues that share an instance key, then notes which issues another one replaces.
fn number_and_cover(mut issues: Vec<Issue>) -> Vec<Issue> {
	let mut seen: HashMap<String, u32> = HashMap::new();
	for issue in &mut issues {
		let times = seen.entry(issue.instance_key.clone()).or_insert(0);
		issue.id = if *times == 0 { issue.instance_key.clone() } else { format!("{}#{}", issue.instance_key, *times) };
		*times += 1;
	}
	let covers: Vec<Option<String>> = issues.iter().map(|issue| covered_by(&issues, issue).map(|other| other.id.clone())).collect();
	for (issue, cover) in issues.iter_mut().zip(covers) {
		issue.covered_by = cover;
	}
	issues
}

/// Marks the dismissed, and leaves out what's replaced if the options say to.
fn apply_options(mut issues: Vec<Issue>, options: &ValidationArgs) -> Vec<Issue> {
	let dismissed: HashSet<&str> = options.dismissed_instance_keys.iter().map(String::as_str).collect();
	for issue in &mut issues {
		issue.dismissed = Some(dismissed.contains(issue.instance_key.as_str()));
	}
	if options.dedupe_overlaps {
		issues.retain(|issue| issue.covered_by.is_none());
	}
	issues
}

/// Every rule, finished.
///
/// A session remembers what the rules found under the last options, since the rules are pure and
/// the app asks again on every render. What's dismissed doesn't reach the rules, so it's no part of the key, and it and
/// whether to leave out what's replaced are applied every time.
pub fn run_rules(session: &Session, options: &ValidationArgs, options_json: &str) -> Vec<Issue> {
	let key = rules_key(options_json);
	let mut last = session.last_validation.borrow_mut();
	let found = match last.as_ref() {
		Some((held, found)) if *held == key => found.clone(),
		_ => {
			let context = Context::new(session, options);
			let found = number_and_cover(rules::RULES.iter().flat_map(|(_, rule)| rule(&context)).collect());
			*last = Some((key, found.clone()));
			found
		}
	};
	apply_options(found, options)
}

/// What the options come to, as far as the rules are concerned. These options have already parsed.
fn rules_key(options_json: &str) -> String {
	let Ok(mut options) = serde_json::from_str::<serde_json::Value>(options_json) else { return options_json.to_string() };
	if let Some(options) = options.as_object_mut() {
		options.shift_remove("dismissedInstanceKeys");
	}
	options.to_string()
}

pub fn run_validation(session: &Session, options_json: &str) -> Result<String, String> {
	let options = ValidationArgs::parse(options_json)?;
	let json = serde_json::to_string(&run_rules(session, &options, options_json)).expect("issues always serialize");
	Ok(if session.is_split() { name_positions_in_issues(session, json, &options) } else { json })
}

/// Issues found on split positions, put back in terms of the canvas. What an issue names decides its instance key, so an issue
/// that was renamed gets a new one, and then all of them are numbered and matched against what's dismissed again.
fn name_positions_in_issues(session: &Session, json: String, options: &ValidationArgs) -> String {
	let positions = &session.positions;
	if !mentions_positions(positions, &json) {
		return json;
	}
	let Ok(mut value) = serde_json::from_str::<Value>(&json) else { return json };
	let Value::Array(issues) = &mut value else { return json };
	let strings = |issue: &Value, field: &str| -> Vec<String> { issue.get(field).and_then(Value::as_array).map_or_else(Vec::new, |ids| ids.iter().filter_map(Value::as_str).map(str::to_string).collect()) };
	for issue in issues.iter_mut() {
		if !mentions_positions(positions, &issue.to_string()) {
			continue;
		}
		rename_value(positions, issue);
		let rule_id = issue.get("ruleId").and_then(Value::as_str).unwrap_or("");
		let key = format!("{rule_id}|{}|{}", key_part(&strings(issue, "relatedNodeIds")), key_part(&strings(issue, "relatedWireIds")));
		issue["instanceKey"] = Value::String(key);
	}
	let dismissed: HashSet<&str> = options.dismissed_instance_keys.iter().map(String::as_str).collect();
	let mut seen: HashMap<String, u32> = HashMap::new();
	for issue in issues.iter_mut() {
		let key = issue.get("instanceKey").and_then(Value::as_str).unwrap_or("").to_string();
		let times = seen.entry(key.clone()).or_insert(0);
		issue["id"] = Value::String(if *times == 0 { key.clone() } else { format!("{key}#{times}") });
		*times += 1;
		issue["dismissed"] = Value::Bool(dismissed.contains(key.as_str()));
	}
	serde_json::to_string(&value).unwrap_or(json)
}

pub fn validation_rules() -> &'static [ValidationRule] {
	&VALIDATION_RULES
}

/// Where validation rules draw their lines.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct ValidationThresholds {
	#[serde(rename = "stringsNeedingFuses")]
	pub strings_needing_fuses: u32,
	#[serde(rename = "inverterOversizeTolerance")]
	pub inverter_oversize_tolerance: f64,
	#[serde(rename = "groundBondSlack")]
	pub ground_bond_slack: f64,
}

pub const THRESHOLDS: ValidationThresholds = ValidationThresholds { strings_needing_fuses: 3, inverter_oversize_tolerance: 1.2, ground_bond_slack: 0.95 };
