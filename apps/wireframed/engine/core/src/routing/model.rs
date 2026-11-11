//! Routing and layout's own view of a diagram, parsed from JSON apart from the session model.
//!
//! The parsing here is looser than [`crate::diagram`] about some fields and stricter about others:
//! ports and data have to be the right shape, and most values inside them are coerced the way JavaScript would.
//! Field order matters: serde also accepts each of these as a sequence, in this order.

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};

use crate::diagram::{PortRole, canonical_legacy_kind, lenient_string, lenient_truthy, number_only};
use crate::jsinterop::{value_is_truthy, value_to_number};
use crate::routing::geometry::Point;
use crate::tables::port_types;

/// A coordinate, as `Number(value)` beside `Number.isFinite(value)`.
///
/// JavaScript does arithmetic on `"5"` and also says it isn't a finite number. So both survive: `"5"` is 5 and not
/// finite, `null` is 0 and not finite, and an absent value is NaN and not finite.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct JsNumber {
	pub value: f64,
	pub is_finite: bool,
}

impl Default for JsNumber {
	fn default() -> Self {
		JsNumber { value: f64::NAN, is_finite: false }
	}
}

impl<'de> Deserialize<'de> for JsNumber {
	fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
		let value = Value::deserialize(deserializer)?;
		Ok(match value.as_f64() {
			Some(number) => JsNumber { value: number, is_finite: number.is_finite() },
			None => JsNumber { value: value_to_number(&value), is_finite: false },
		})
	}
}

/// `Number(value)`, with an absent value as NaN.
fn js_number<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f64, D::Error> {
	Ok(value_to_number(&Value::deserialize(deserializer)?))
}

fn nan() -> f64 {
	f64::NAN
}

/// A value that was present, keeping `null` as `Some(Null)`, which differs from absent to the code that reads it.
fn present_value<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Value>, D::Error> {
	Value::deserialize(deserializer).map(Some)
}

/// JavaScript truthiness of a value, with `null` as no value at all.
fn optional_truthy<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<bool>, D::Error> {
	let value = Value::deserialize(deserializer)?;
	Ok((!value.is_null()).then(|| value_is_truthy(&value)))
}

/// A node as routing and layout see it.
#[derive(Clone, Debug, Deserialize)]
pub struct RNode {
	pub id: String,
	#[serde(rename = "type", default, deserialize_with = "lenient_string")]
	pub node_type: Option<String>,
	#[serde(default)]
	pub x: JsNumber,
	#[serde(default)]
	pub y: JsNumber,
	#[serde(default)]
	pub ports: Vec<RPort>,
	#[serde(default)]
	pub data: RNodeData,
}

impl RNode {
	pub fn is_line(&self) -> bool {
		self.node_type.as_deref() == Some("line")
	}

	pub fn has_finite_position(&self) -> bool {
		self.x.is_finite && self.y.is_finite
	}

	/// The port with this id. The first, if ids repeat.
	pub fn port(&self, id: &str) -> Option<&RPort> {
		self.ports.iter().find(|port| port.id == id)
	}
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct RNodeData {
	#[serde(default, deserialize_with = "number_only")]
	pub width: Option<f64>,
	#[serde(default, deserialize_with = "number_only")]
	pub height: Option<f64>,
	#[serde(default, deserialize_with = "number_only")]
	pub rotation: Option<f64>,
	#[serde(rename = "flipHorizontal", default, deserialize_with = "lenient_truthy")]
	pub flip_horizontal: bool,
	#[serde(rename = "flipVertical", default, deserialize_with = "lenient_truthy")]
	pub flip_vertical: bool,
	#[serde(rename = "componentId", default, deserialize_with = "lenient_string")]
	pub component_id: Option<String>,
	#[serde(rename = "lineEndX", default, deserialize_with = "number_only")]
	pub line_end_x: Option<f64>,
	#[serde(rename = "lineEndY", default, deserialize_with = "number_only")]
	pub line_end_y: Option<f64>,
	#[serde(rename = "strokeWidth", default, deserialize_with = "number_only")]
	pub stroke_width: Option<f64>,
	#[serde(rename = "attachedToId", default, deserialize_with = "lenient_string")]
	pub attached_to_id: Option<String>,
}

/// A connection point on an [`RNode`].
#[derive(Clone, Debug, Deserialize)]
#[serde(from = "RPortRepr")]
pub struct RPort {
	pub id: String,
	pub side: Option<String>,
	pub offset: Option<f64>,
	pub local: Option<RPortLocal>,
	/// The canonical port type. Empty for a custom port, and for an older port with no `kind`.
	pub kind: Option<String>,
	pub is_custom: bool,
	pub role: Option<PortRole>,
}

impl RPort {
	/// The position in the node's own coordinates, if it has one that can be used.
	pub fn finite_local(&self) -> Option<Point> {
		let local = self.local.as_ref()?;
		let (x, y) = (local.x?, local.y?);
		(x.is_finite() && y.is_finite()).then_some(Point { x, y })
	}
}

#[derive(Clone, Copy, Debug, Default, Deserialize)]
pub struct RPortLocal {
	#[serde(default, deserialize_with = "number_only")]
	pub x: Option<f64>,
	#[serde(default, deserialize_with = "number_only")]
	pub y: Option<f64>,
}

/// The port as JSON has it, in either generation.
///
/// Current: `type`, `role`, `custom` and `placement`. Older: `kind`, `side`, `offset` and `local`. `label` is common.
#[derive(Deserialize)]
struct RPortRepr {
	id: String,
	#[serde(default, deserialize_with = "lenient_string")]
	side: Option<String>,
	#[serde(default, deserialize_with = "lenient_string")]
	kind: Option<String>,
	#[serde(default, deserialize_with = "lenient_string")]
	label: Option<String>,
	#[serde(default, deserialize_with = "number_only")]
	offset: Option<f64>,
	#[serde(default)]
	local: Option<RPortLocal>,
	#[serde(default)]
	placement: Option<RPlacementRepr>,
	#[serde(rename = "type", default, deserialize_with = "lenient_string")]
	port_type: Option<String>,
	#[serde(default, deserialize_with = "lenient_string")]
	role: Option<String>,
	/// `null` is the same as leaving it out: the port is older unless something else says otherwise.
	#[serde(default)]
	custom: Option<Value>,
}

#[derive(Deserialize)]
struct RPlacementRepr {
	#[serde(default, deserialize_with = "lenient_string")]
	side: Option<String>,
	#[serde(default, deserialize_with = "number_only")]
	offset: Option<f64>,
	#[serde(default)]
	local: Option<RPortLocal>,
}

impl From<RPortRepr> for RPort {
	fn from(repr: RPortRepr) -> Self {
		let RPortRepr { id, side, kind, label, offset, local, placement, port_type, role, custom } = repr;
		let (placement_side, placement_offset, placement_local, has_placement) = match placement {
			Some(placement) => (placement.side, placement.offset, placement.local, true),
			None => (None, None, None, false),
		};
		let is_current = port_type.is_some() || role.is_some() || custom.is_some() || (has_placement && kind.is_none());
		let (kind, is_custom, role) = if is_current {
			if custom.is_some() {
				(None, true, None)
			} else {
				let canonical = port_type.as_deref().and_then(port_types::find).map_or("OPEN", |row| row.id);
				(Some(canonical.to_string()), false, role.as_deref().and_then(PortRole::from_name))
			}
		} else {
			let canonical = kind.as_deref().and_then(|kind| canonical_legacy_kind(kind, label.as_deref()));
			(canonical.map(str::to_string), kind.as_deref() == Some("CUSTOM"), None)
		};
		RPort {
			id,
			side: placement_side.or(side),
			offset: placement_offset.or(offset),
			local: placement_local.or(local),
			kind,
			is_custom,
			role,
		}
	}
}

/// A wire as routing and layout see it.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct RWire {
	pub id: String,
	#[serde(rename = "sourceNodeId", default)]
	pub source_node_id: String,
	#[serde(rename = "sourcePortId", default)]
	pub source_port_id: String,
	#[serde(rename = "targetNodeId", default)]
	pub target_node_id: String,
	#[serde(rename = "targetPortId", default)]
	pub target_port_id: String,
	#[serde(default)]
	pub midpoints: Option<Vec<Midpoint>>,
	#[serde(rename = "routingMode", default, deserialize_with = "lenient_string")]
	pub routing_mode: Option<String>,
	#[serde(rename = "connectionType", default, deserialize_with = "lenient_string")]
	pub connection_type: Option<String>,
	#[serde(rename = "wireSize", default, deserialize_with = "present_value")]
	pub wire_size: Option<Value>,
	#[serde(rename = "strokeWidth", default, deserialize_with = "number_only")]
	pub stroke_width: Option<f64>,
	#[serde(rename = "type", default, deserialize_with = "lenient_string")]
	pub wire_type: Option<String>,
	#[serde(rename = "parallelGroupId", default, deserialize_with = "lenient_string")]
	pub parallel_group_id: Option<String>,
	#[serde(rename = "bundleId", default, deserialize_with = "lenient_string")]
	pub bundle_id: Option<String>,
	#[serde(rename = "bundleOrder", default, deserialize_with = "number_only")]
	pub bundle_order: Option<f64>,
	#[serde(rename = "bundleSpec", default)]
	pub bundle_spec: Option<BundleSpec>,
}

/// A bend the user or the router placed on a wire. A missing coordinate is NaN, as `Number(undefined)` is.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Midpoint {
	#[serde(default, deserialize_with = "lenient_string")]
	pub id: Option<String>,
	#[serde(default = "nan", deserialize_with = "js_number")]
	pub x: f64,
	#[serde(default = "nan", deserialize_with = "js_number")]
	pub y: f64,
	#[serde(rename = "isPortStub", default, deserialize_with = "optional_truthy", skip_serializing_if = "Option::is_none")]
	pub is_port_stub: Option<bool>,
}

/// How a wire's bundle is laid out. Fields this doesn't name are kept with it.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct BundleSpec {
	#[serde(default)]
	pub spine: Vec<Point>,
	#[serde(rename = "tieSpacing", default, deserialize_with = "number_only", skip_serializing_if = "Option::is_none")]
	pub tie_spacing: Option<f64>,
	#[serde(rename = "bakedKey", default, deserialize_with = "lenient_string", skip_serializing_if = "Option::is_none")]
	pub baked_key: Option<String>,
	#[serde(flatten)]
	pub extra: Map<String, Value>,
}

#[cfg(test)]
mod tests {
	use super::*;

	fn port(json: &str) -> RPort {
		serde_json::from_str(json).unwrap()
	}

	#[test]
	fn null_custom_is_the_same_as_no_custom() {
		let with_kind = port(r#"{"id":"p","custom":null,"kind":"DC+"}"#);
		let older = port(r#"{"id":"p","kind":"DC+"}"#);
		assert_eq!(with_kind.kind, older.kind);
		assert!(!with_kind.is_custom);

		// Nothing marks this as a current port, so it isn't "OPEN", which is what a current port with no type is.
		let bare = port(r#"{"id":"p","custom":null}"#);
		assert_eq!(bare.kind, None);
		assert!(!bare.is_custom);
		assert_eq!(port(r#"{"id":"p","custom":null,"type":"DC+"}"#).kind.as_deref(), Some("DC+"));
		assert_eq!(port(r#"{"id":"p","custom":null,"placement":{}}"#).kind.as_deref(), Some("OPEN"));

		// The sequence form goes through the same field.
		let in_sequence = port(r#"["p",null,"DC+",null,null,null,null,null,null,null]"#);
		assert_eq!(in_sequence.kind, older.kind);
	}

	#[test]
	fn any_other_custom_makes_the_port_custom() {
		for custom in ["5", "0", "false", "\"\"", "{}"] {
			let custom_port = port(&format!(r#"{{"id":"p","custom":{custom},"kind":"DC+"}}"#));
			assert!(custom_port.is_custom, "{custom}");
			assert_eq!(custom_port.kind, None, "{custom}");
		}
	}
}
