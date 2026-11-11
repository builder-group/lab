//! The diagram model: what `load_diagram` parses and everything downstream reads.
//!
//! The JSON is written by the app (`toEngineNode` in `src/modules/engine/diagram.ts`), and also by older versions of it.
//! Parsing is exact because serde's error text reaches callers. Field order decides which error comes first, the
//! `Repr` types carry the struct names that appear in messages, and each field's strictness is deliberate.
//!
//! - A strict field (`Option<String>`, `Option<f64>`) fails the whole diagram on a wrong JSON type.
//! - A lenient field (`lenient_*`) never fails: it converts the way JavaScript would.
//! - Unknown keys in node data, wires and distributor fuses stay in `extra`, sorted by key. Unknown keys anywhere
//!   else are dropped.
//!
//! Serializing gives the form the settle fixpoint compares: declaration order, and `null` for most absent values. That is
//! not the input's shape.

use std::collections::BTreeMap;

use serde::de::{Deserialize, Deserializer};
use serde::{Serialize, Serializer};
use serde_json::Value;

use crate::jsinterop;
use crate::tables::archetypes::{self, Archetype};
use crate::tables::port_types;

/// A whole diagram. Both lists default to empty, and it also accepts the two-element array form.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
pub struct Diagram {
	#[serde(default)]
	pub nodes: Vec<DiagramNode>,
	#[serde(default)]
	pub wires: Vec<Wire>,
}

/// A component on the canvas.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
#[serde(from = "DiagramNodeRepr")]
pub struct DiagramNode {
	pub id: String,
	#[serde(rename = "type")]
	pub node_type: Option<String>,
	pub x: f64,
	pub y: f64,
	pub data: NodeData,
	pub ports: Vec<Port>,
}

#[derive(serde::Deserialize)]
struct DiagramNodeRepr {
	id: String,
	#[serde(rename = "type", default)]
	node_type: Option<String>,
	#[serde(default, deserialize_with = "lenient_number_or_zero")]
	x: f64,
	#[serde(default, deserialize_with = "lenient_number_or_zero")]
	y: f64,
	#[serde(default)]
	data: NodeData,
	#[serde(default)]
	ports: Vec<Port>,
}

impl From<DiagramNodeRepr> for DiagramNode {
	fn from(repr: DiagramNodeRepr) -> Self {
		let mut node = DiagramNode { id: repr.id, node_type: repr.node_type, x: repr.x, y: repr.y, data: repr.data, ports: repr.ports };
		if node.ports.iter().any(Port::is_ground) && node.archetype_of_component() == Some(Archetype::ChassisGround) {
			for port in &mut node.ports {
				port.is_chassis_stud = port.is_ground();
			}
		}
		node
	}
}

impl DiagramNode {
	/// The component's id, falling back to the node's type for diagrams that predate component ids.
	pub fn component_key(&self) -> &str {
		match self.data.component_id.as_deref() {
			Some(id) if !id.is_empty() => id,
			_ => self.node_type.as_deref().unwrap_or(""),
		}
	}

	pub fn archetype_of_component(&self) -> Option<Archetype> {
		archetypes::archetype_for_component(self.component_key())
	}

	/// The archetype a specific model has been classified as overrides a generic component's. An unrecognised
	/// classification leaves the node with no archetype.
	pub fn effective_archetype(&self) -> Option<Archetype> {
		effective_archetype(self.data.component_id.as_deref()?, self.data.classified_archetype.as_deref())
	}

	pub fn port(&self, id: &str) -> Option<&Port> {
		self.ports.iter().find(|port| port.id == id)
	}
}

/// A node's settings. Most of what's here varies by component, so the common keys are typed and the rest are in `extra`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
pub struct NodeData {
	#[serde(rename = "componentId", default)]
	pub component_id: Option<String>,
	#[serde(default)]
	pub label: Option<String>,
	#[serde(default)]
	pub model: Option<String>,
	#[serde(rename = "modelName", default)]
	pub model_name: Option<String>,
	#[serde(default)]
	pub category: Option<String>,
	#[serde(rename = "classifiedArchetype", default)]
	pub classified_archetype: Option<String>,
	#[serde(default)]
	pub properties: Vec<ComponentProperty>,
	#[serde(default)]
	pub fuses: Vec<DistributorFuse>,
	#[serde(rename = "seriesAllowed", default)]
	pub series_allowed: Option<bool>,
	#[serde(rename = "groundType", default)]
	pub ground_type: Option<String>,
	#[serde(default)]
	pub rating: Option<Value>,
	#[serde(default)]
	pub poles: Option<Value>,
	#[serde(rename = "bladeCount", default, deserialize_with = "lenient_number")]
	pub blade_count: Option<f64>,
	#[serde(rename = "bladeRatings", default)]
	pub blade_ratings: Option<Value>,
	#[serde(rename = "outletCount", default, deserialize_with = "lenient_number")]
	pub outlet_count: Option<f64>,
	#[serde(flatten)]
	pub extra: BTreeMap<String, Value>,
}

/// One row of a node's property panel. Nothing here is required, and the array form is accepted.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
pub struct ComponentProperty {
	#[serde(default)]
	pub id: String,
	#[serde(default)]
	pub name: String,
	#[serde(default)]
	pub value: Option<Value>,
	#[serde(default, deserialize_with = "lenient_truthy")]
	pub visible: bool,
	#[serde(rename = "isDefault", default)]
	pub is_default: Option<bool>,
	#[serde(rename = "userEdited", default)]
	pub user_edited: Option<bool>,
	#[serde(rename = "calculationInfo", default)]
	pub calculation_info: Option<Value>,
}

/// A fuse slot on a distributor.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
pub struct DistributorFuse {
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub label: Option<String>,
	#[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "lenient_string")]
	pub amp: Option<String>,
	#[serde(rename = "connectedNodeId", default, skip_serializing_if = "Option::is_none")]
	pub connected_node_id: Option<String>,
	#[serde(rename = "calculationInfo", default, skip_serializing_if = "Option::is_none")]
	pub calculation_info: Option<Value>,
	#[serde(flatten)]
	pub extra: BTreeMap<String, Value>,
}

/// A connection point on a node.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
#[serde(from = "PortRepr")]
pub struct Port {
	pub id: String,
	#[serde(rename = "type")]
	pub port_type: Option<String>,
	pub conductor: Option<String>,
	pub role: Option<PortRole>,
	pub ordinal: Option<f64>,
	pub side: Option<String>,
	pub index: Option<f64>,
	pub offset: Option<f64>,
	pub label: Option<String>,
	pub marking: Option<String>,
	pub custom: Option<CustomPort>,
	pub termination: Option<Value>,
	/// On a chassis ground, whether this is one of the GND studs, as opposed to a marked terminal.
	#[serde(skip)]
	pub is_chassis_stud: bool,
}

impl Port {
	pub fn is_ground(&self) -> bool {
		self.port_type.as_deref() == Some("GND")
	}
}

/// What a port does on a switch or a throw.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PortRole {
	In,
	Out,
	Load,
	Bat,
	Bus,
	Common,
	Position,
}

impl PortRole {
	pub const ALL: [PortRole; 7] = [PortRole::In, PortRole::Out, PortRole::Load, PortRole::Bat, PortRole::Bus, PortRole::Common, PortRole::Position];

	pub fn as_str(self) -> &'static str {
		match self {
			PortRole::In => "in",
			PortRole::Out => "out",
			PortRole::Load => "load",
			PortRole::Bat => "bat",
			PortRole::Bus => "bus",
			PortRole::Common => "common",
			PortRole::Position => "position",
		}
	}

	pub fn from_name(name: &str) -> Option<PortRole> {
		PortRole::ALL.into_iter().find(|role| role.as_str() == name)
	}
}

impl Serialize for PortRole {
	fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
		serializer.serialize_str(self.as_str())
	}
}

/// A user-defined port. Its id and name are free text, and it has no conductor.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
#[serde(expecting = "struct CustomRef")]
pub struct CustomPort {
	#[serde(default, deserialize_with = "lenient_string")]
	pub id: Option<String>,
	#[serde(default, deserialize_with = "lenient_string")]
	pub name: Option<String>,
	#[serde(default, deserialize_with = "lenient_string")]
	pub color: Option<String>,
}

/// The port as JSON has it, in either generation.
///
/// Current: `type`, `role`, `ordinal`, `marking`, `custom` and `placement`.
/// Older: `kind`, `side`, `offset`, `customPortId` and `customPortName`. `index`, `label` and `termination` are common.
#[derive(serde::Deserialize)]
#[serde(rename = "PortRepr")]
struct PortRepr {
	id: String,
	#[serde(default)]
	kind: Option<String>,
	#[serde(default)]
	side: Option<String>,
	#[serde(default)]
	index: Option<f64>,
	#[serde(default)]
	offset: Option<f64>,
	#[serde(default)]
	label: Option<String>,
	#[serde(rename = "customPortId", default)]
	custom_port_id: Option<String>,
	#[serde(rename = "customPortName", default)]
	custom_port_name: Option<String>,
	#[serde(default)]
	termination: Option<Value>,
	#[serde(rename = "type", default, deserialize_with = "lenient_string")]
	port_type: Option<String>,
	#[serde(default, deserialize_with = "lenient_string")]
	role: Option<String>,
	#[serde(default, deserialize_with = "number_only")]
	ordinal: Option<f64>,
	#[serde(default, deserialize_with = "lenient_string")]
	marking: Option<String>,
	#[serde(default)]
	placement: Option<PlacementRepr>,
	#[serde(default)]
	custom: Option<CustomPort>,
}

#[derive(serde::Deserialize)]
#[serde(rename = "PlacementRepr")]
struct PlacementRepr {
	#[serde(default, deserialize_with = "lenient_string")]
	side: Option<String>,
	#[serde(default, deserialize_with = "number_only")]
	offset: Option<f64>,
}

impl From<PortRepr> for Port {
	fn from(repr: PortRepr) -> Self {
		let PortRepr { id, kind, side, index, offset, label, custom_port_id, custom_port_name, termination, port_type, role, ordinal, marking, placement, custom } =
			repr;
		let has_placement = placement.is_some();
		let (placement_side, placement_offset) = placement.map_or((None, None), |placement| (placement.side, placement.offset));

		let current = port_type.is_some() || role.is_some() || custom.is_some() || (has_placement && kind.is_none());
		if !current {
			let is_custom = kind.as_deref() == Some("CUSTOM");
			let port_type = kind.as_deref().and_then(|kind| canonical_legacy_kind(kind, label.as_deref()));
			return Port {
				id,
				conductor: port_type.and_then(port_types::conductor_of),
				port_type: port_type.map(str::to_string),
				role: None,
				ordinal,
				side: side.or(placement_side),
				index,
				offset: offset.or(placement_offset),
				label,
				marking,
				custom: is_custom.then_some(CustomPort { id: custom_port_id, name: custom_port_name, color: None }),
				termination,
				is_chassis_stud: false,
			};
		}

		let canonical_type = match (&custom, &port_type) {
			(Some(_), _) => None,
			(None, Some(given)) => Some(port_types::find(given).map_or("OPEN", |row| row.id)),
			(None, None) => Some("OPEN"),
		};
		Port {
			id,
			conductor: canonical_type.and_then(port_types::conductor_of),
			port_type: canonical_type.map(str::to_string),
			role: if custom.is_some() { None } else { role.as_deref().and_then(PortRole::from_name) },
			ordinal,
			side: placement_side.or(side),
			index,
			offset: placement_offset.or(offset),
			label,
			marking,
			custom,
			termination,
			is_chassis_stud: false,
		}
	}
}

/// What an older `kind` means now. An unrecognised one is an open terminal, `CUSTOM` and the empty string have no
/// type, and older diagrams spelled HDMI as a signal port with that label.
pub(crate) fn canonical_legacy_kind(kind: &str, label: Option<&str>) -> Option<&'static str> {
	match kind {
		"" | "CUSTOM" => None,
		"CHASSIS" => Some("GND"),
		"D+" => Some("SIG"),
		"SIG" if label.is_some_and(|label| label.trim().eq_ignore_ascii_case("hdmi")) => Some("HDMI"),
		_ => Some(port_types::find(kind).map_or("OPEN", |row| row.id)),
	}
}

/// A connection between two ports.
#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
pub struct Wire {
	pub id: String,
	#[serde(rename = "sourceNodeId", default)]
	pub source_node_id: String,
	#[serde(rename = "sourcePortId", default)]
	pub source_port_id: String,
	#[serde(rename = "targetNodeId", default)]
	pub target_node_id: String,
	#[serde(rename = "targetPortId", default)]
	pub target_port_id: String,
	#[serde(rename = "connectionType", default)]
	pub connection_type: Option<String>,
	/// `null` is kept as a value: R-41 reads it as a size of 0, where no field at all has no size to compare.
	#[serde(rename = "wireSize", default, deserialize_with = "present_value")]
	pub wire_size: Option<Value>,
	#[serde(rename = "wireSizeUnit", default)]
	pub wire_size_unit: Option<String>,
	#[serde(rename = "isAutoSized", default)]
	pub is_auto_sized: Option<bool>,
	#[serde(rename = "wireLength", default)]
	pub wire_length: Option<f64>,
	#[serde(rename = "wireLengthUnit", default)]
	pub wire_length_unit: Option<String>,
	#[serde(rename = "circuitRunLength", default)]
	pub circuit_run_length: Option<f64>,
	#[serde(rename = "circuitRunLengthUnit", default)]
	pub circuit_run_length_unit: Option<String>,
	#[serde(rename = "voltageDropOverride", default, deserialize_with = "lenient_number")]
	pub voltage_drop_override: Option<f64>,
	#[serde(rename = "tempRatingOverride", default, deserialize_with = "lenient_temperature_rating")]
	pub temp_rating_override: Option<u32>,
	#[serde(rename = "ambientTempOverride", default, deserialize_with = "lenient_number")]
	pub ambient_temp_override: Option<f64>,
	#[serde(rename = "groupedCircuitsOverride", default, deserialize_with = "lenient_number")]
	pub grouped_circuits_override: Option<f64>,
	#[serde(rename = "installationMethodOverride", default)]
	pub installation_method_override: Option<String>,
	#[serde(rename = "parallelCount", default, deserialize_with = "number_only")]
	pub parallel_count: Option<f64>,
	#[serde(rename = "parallelFuseTopology", default)]
	pub parallel_fuse_topology: Option<String>,
	#[serde(rename = "sizingDismissed", default)]
	pub sizing_dismissed: Option<bool>,
	#[serde(rename = "type", default, deserialize_with = "lenient_string")]
	pub wire_type: Option<String>,
	#[serde(flatten)]
	pub extra: BTreeMap<String, Value>,
}

/// See [`DiagramNode::effective_archetype`].
pub fn effective_archetype(component_id: &str, classified_archetype: Option<&str>) -> Option<Archetype> {
	if component_id.is_empty() {
		return None;
	}
	let by_component = archetypes::archetype_for_component(component_id)?;
	match classified_archetype {
		Some(classified) if by_component.is_generic() && !classified.is_empty() => match Archetype::from_name(classified) {
			Some(known) if known.is_generic() => Some(by_component),
			other => other,
		},
		_ => Some(by_component),
	}
}

// ---------------------------------------------------------------------------------------- lenient fields

/// Parses a value that may be absent. `null` is no value at all, as JS `??` saw it.
fn optional_value<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Value>, D::Error> {
	Option::<Value>::deserialize(deserializer)
}

/// A field that's there, whatever it holds, `null` included. A field that isn't there takes its default.
fn present_value<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Value>, D::Error> {
	Value::deserialize(deserializer).map(Some)
}

/// `Number(value)`, with `null` and NaN as no value.
fn lenient_number<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<f64>, D::Error> {
	Ok(optional_value(deserializer)?.as_ref().map(jsinterop::value_to_number).filter(|number| !number.is_nan()))
}

/// `Number(value) || 0`: a coordinate is always a number.
fn lenient_number_or_zero<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f64, D::Error> {
	Ok(lenient_number(deserializer)?.unwrap_or(0.0))
}

/// Only actual numbers count, and anything else is treated as absent. NaN can't be written in JSON.
pub(crate) fn number_only<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<f64>, D::Error> {
	Ok(optional_value(deserializer)?.as_ref().and_then(Value::as_f64))
}

/// `String(value)`, with `null` as no value.
pub(crate) fn lenient_string<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
	Ok(optional_value(deserializer)?.as_ref().map(jsinterop::value_to_string))
}

/// JavaScript truthiness of the value, with `null` false.
pub(crate) fn lenient_truthy<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
	Ok(optional_value(deserializer)?.is_some_and(|value| jsinterop::value_is_truthy(&value)))
}

/// Only the conductor temperature ratings that exist are kept. Anything else means no override.
fn lenient_temperature_rating<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<u32>, D::Error> {
	Ok(lenient_number(deserializer)?.filter(|rating| [60.0, 75.0, 90.0, 105.0].contains(rating)).map(|rating| rating as u32))
}
