//! The switch topologies: how each kind of switch joins its terminals in each position.

use std::sync::OnceLock;

use serde::Serialize;

use super::switch_topology_named::named_topologies;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SwitchTopology {
	pub id: String,
	pub label: String,
	pub terminals: Vec<Terminal>,
	pub positions: Vec<ThrowPosition>,
	/// A position exists that joins what are otherwise alternatives.
	pub combines: bool,
}

/// A terminal on a switch. The terminals of a `group` are always switched together.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Terminal {
	pub conductor: String,
	pub role: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub ordinal: Option<u32>,
	pub group: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub lane: Option<String>,
}

/// One position of the switch, and the groups it joins.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ThrowPosition {
	pub id: String,
	pub label: String,
	pub joins: Vec<Vec<String>>,
}

pub fn terminal(conductor: &str, role: &str, ordinal: Option<u32>, group: &str, lane: Option<&str>) -> Terminal {
	Terminal { conductor: conductor.to_string(), role: role.to_string(), ordinal, group: group.to_string(), lane: lane.map(str::to_string) }
}

pub fn position(id: &str, label: &str, joins: &[&[&str]]) -> ThrowPosition {
	ThrowPosition { id: id.to_string(), label: label.to_string(), joins: joins.iter().map(|join| join.iter().map(|group| group.to_string()).collect()).collect() }
}

/// The multi-step families: a common group, and a group per step, all with the same conductors.
const MULTI_STEP_PLANS: [(&str, &str, &[&str]); 4] = [
	("dc1", "1-pole (DC+)", &["DC+"]),
	("dc2", "2-pole (DC+ / DC-)", &["DC+", "DC-"]),
	("ac2", "2-pole (L / N)", &["L", "N"]),
	("ac3", "3-pole (L / L2 / N)", &["L", "L2", "N"]),
];

const MULTI_STEP_PREFIX: &str = "multi-step-";

fn multi_step_topology(plan: &str, poles: &str, conductors: &[&str], steps: u32) -> SwitchTopology {
	let mut terminals: Vec<Terminal> = conductors.iter().map(|conductor| terminal(conductor, "common", None, "common", None)).collect();
	let mut positions = vec![position("off", "OFF", &[])];
	for step in 1..=steps {
		let group = format!("step{step}");
		terminals.extend(conductors.iter().map(|conductor| terminal(conductor, "position", Some(step), &group, None)));
		positions.push(position(&group, &step.to_string(), &[&[&group, "common"]]));
	}
	SwitchTopology {
		id: format!("{MULTI_STEP_PREFIX}{plan}-{steps}"),
		label: format!("{steps} positions + OFF \u{b7} {poles}"),
		terminals,
		positions,
		combines: false,
	}
}

/// Every topology, in the order `switch_topologies` lists them.
pub fn all() -> &'static [SwitchTopology] {
	static ALL: OnceLock<Vec<SwitchTopology>> = OnceLock::new();
	ALL.get_or_init(|| {
		let mut topologies = named_topologies();
		for (plan, poles, conductors) in MULTI_STEP_PLANS {
			topologies.extend((2..=9).map(|steps| multi_step_topology(plan, poles, conductors, steps)));
		}
		topologies
	})
}

pub fn find(id: &str) -> Option<&'static SwitchTopology> {
	all().iter().find(|topology| topology.id == id)
}

pub fn is_multi_step(id: &str) -> bool {
	id.starts_with(MULTI_STEP_PREFIX)
}

/// The plan of a multi-step topology id: `multi-step-<plan>-<one digit>`, for a plan that exists.
pub fn multi_step_plan(id: &str) -> Option<&'static str> {
	let rest = id.strip_prefix(MULTI_STEP_PREFIX)?;
	let (plan, digit) = rest.rsplit_once('-')?;
	if digit.len() != 1 || !digit.as_bytes()[0].is_ascii_digit() {
		return None;
	}
	MULTI_STEP_PLANS.iter().find(|(name, _, _)| *name == plan).map(|(name, _, _)| *name)
}

/// Components that are always one topology, sorted by id.
const COMPONENT_TOPOLOGIES: [(&str, &str); 20] = [
	("ac-multi-position-switch", "multi-step-ac2-3"),
	("ac-source-selector", "ac-source-2"),
	("bep-battery-selector", "selector-4-position"),
	("bep-dual-bank-control-switch", "dual-circuit-plus"),
	("bep-heavy-duty-selector", "selector-4-position"),
	("bep-pro-installer-selector", "selector-4-position"),
	("blue-sea-ac-rotary-switch", "ac-source-2"),
	("blue-sea-ac-source-selector", "ac-source-2"),
	("blue-sea-battery-selector", "selector-4-position"),
	("blue-sea-dual-circuit-switch", "dual-circuit"),
	("dc-battery-selector-switch", "selector-4-position"),
	("dc-dual-circuit-switch", "dual-circuit"),
	("dc-multi-position-switch", "multi-step-dc1-4"),
	("egis-battery-selector", "selector-4-position"),
	("egis-dual-circuit-switch", "dual-circuit"),
	("egis-e-series-dual-circuit", "dual-circuit"),
	("egis-e-series-selector", "selector-4-position"),
	("egis-hd-selector", "selector-4-position"),
	("perko-battery-selector", "selector-4-position"),
	("reliance-protran2-transfer-switch", "ac-source-2-split"),
];

/// The topology a component always has, if it does.
pub fn component_topology_id(component_id: &str) -> Option<&'static str> {
	let at = COMPONENT_TOPOLOGIES.binary_search_by(|(id, _)| id.as_bytes().cmp(component_id.as_bytes())).ok()?;
	Some(COMPONENT_TOPOLOGIES[at].1)
}
