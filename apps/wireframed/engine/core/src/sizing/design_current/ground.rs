//! Wires that don't carry load current: a shunt's sense lead, and safety grounds, sized for the fault they'd take.

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::simulation::classify::is_negative_busbar;
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::has_port_type;
use crate::jsinterop::{number_to_string, to_fixed};
use crate::simulation::ratings::{dc_input_volts, inverter_real_power, is_inverter};
use crate::sizing::design_current::{BufferedDemand, DesignCurrent, DesignInputs, contribution_lines, find_node, is_source_side_distributor, node_label, own_port_id, port_named, rounded};
use crate::sizing::netlist::{WireProtection, is_ground_point, is_lynx_power_in};
use crate::vehicle_side::is_shunt;
use crate::wire_sizing::cable::CurrentSource;
use crate::wire_sizing::device_current::device_current;

/// The fuse a shunt's own supply lead is given.
const SENSE_LEAD_AMPS: f64 = 1.0;
const INVERTER_ASSUMED_WATTS: f64 = 1000.0;

/// A wire from a shunt's sense or supply port, on the DC+ side: it only carries the shunt's own supply.
pub(super) fn shunt_sense_lead(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	if !inputs.has_end(wire, "DC+") {
		return None;
	}
	let ends = [(&wire.source_node_id, &wire.source_port_id), (&wire.target_node_id, &wire.target_port_id)];
	let shunt = ends.into_iter().find_map(|(node_id, port_id)| {
		let node = find_node(inputs.view, node_id)?;
		if !is_shunt(node) || is_lynx_power_in(node) || node_capabilities(node).is_direct_connect_bus {
			return None;
		}
		// A role up to `Bus` means it's a power port.
		let is_power_port = node.ports.iter().find(|port| port.id == *port_id).is_some_and(|port| port.role.is_some_and(|role| (role as u8) < 5));
		(!is_power_port).then_some(node)
	})?;
	let detail = format!("Sense lead to {}: carries the shunt's own supply, not load current (fused at 1A) — sized at the minimum", node_label(shunt, "shunt"));
	Some(DesignCurrent { current_a: Some(SENSE_LEAD_AMPS), fuse_rating: None, detail, source: CurrentSource::DeviceRating })
}

fn is_main_ground_hub(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	capabilities.is_busbar || capabilities.is_battery || is_source_side_distributor(node) || node_capabilities(node).is_fuse_box || is_negative_busbar(node, &capabilities)
}

/// A ground from the main negative to the chassis: it has to take everything the system can put through it.
fn main_ground(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let ends = [find_node(inputs.view, &wire.source_node_id), find_node(inputs.view, &wire.target_node_id)];
	let hub = ends.into_iter().flatten().find(|node| is_main_ground_hub(node))?;
	if !ends.into_iter().flatten().any(is_ground_point) {
		return None;
	}
	let voltage = inputs.system_voltage();
	let demand = inputs.demand_at(hub, voltage, None);
	let buffers = &inputs.buffers;
	let buffered = BufferedDemand::of(&demand, buffers);
	if buffered.largest <= 0.0 {
		return None;
	}
	let sources_govern = buffered.from_loads <= buffered.from_sources;
	let buffer = if sources_govern { format!("× {} continuous", to_fixed(buffers.continuous, 2)) } else { format!("× {} non-continuous", to_fixed(buffers.non_continuous, 2)) };
	let current_a = buffered.largest.ceil();
	let mut detail = format!(
		"Main ground ({}V): max({}A sources, {}A loads) = {}A {} ({buffer})",
		number_to_string(voltage),
		rounded(buffered.from_sources),
		rounded(buffered.from_loads),
		number_to_string(current_a),
		if sources_govern { "sources" } else { "loads" },
	);
	let lines = contribution_lines(&demand, &buffered, buffers);
	if !lines.is_empty() {
		detail.push('\n');
		detail.push_str(&lines.join("\n"));
	}
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::UpstreamSum })
}

/// "12", "24" or "48" as a word of their own in a lowercased label, followed by a "v" or "/": `\b(12|24|48)\s*[v/]`.
fn voltage_in_label(label: &str) -> Option<f64> {
	let bytes = label.as_bytes();
	for start in 0..bytes.len() {
		if start > 0 && (!label.is_char_boundary(start) || bytes[start - 1] == b'_' || bytes[start - 1].is_ascii_alphanumeric()) {
			continue;
		}
		for (text, volts) in [("12", 12.0), ("24", 24.0), ("48", 48.0)] {
			if let Some(after) = label[start..].strip_prefix(text)
				&& after.trim_start_matches(char::is_whitespace).starts_with(['v', '/'])
			{
				return Some(volts);
			}
		}
	}
	None
}

/// A device's chassis ground: its feed's current if it's an inverter with a DC+ feed, or its power at its DC voltage; for anything
/// else, what the device draws.
fn device_ground(device: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let voltage = inputs.voltage;
	if !is_inverter(device) {
		let current = device_current(device, voltage, inputs.buffers.continuous, true)?;
		let detail = format!("Ground sized for {} at {}A", node_label(device, "device"), number_to_string(current.amps));
		return Some(DesignCurrent { current_a: Some(current.amps), fuse_rating: None, detail, source: CurrentSource::DeviceRating });
	}
	let is_dc_feed = |wire: &&Wire| (wire.source_node_id == device.id || wire.target_node_id == device.id) && port_named(device, own_port_id(wire, &device.id)).is_some_and(|port| has_port_type(port, "DC+"));
	if let Some(feed) = inputs.view.wires.iter().find(is_dc_feed)
		&& let found = inputs.cycle.design_current_of(feed, voltage, false, &inputs.buffers, inputs.in_progress)
		&& let Some(feed_current) = found.current_a.filter(|current| *current > 0.0)
	{
		let detail = format!("Inverter casing ground sized to match DC+ feed ({}A): {}", number_to_string(feed_current), found.detail);
		return Some(DesignCurrent { detail, ..found });
	}
	let watts = inverter_real_power(device).unwrap_or(INVERTER_ASSUMED_WATTS);
	let label = device.data.label.as_deref().unwrap_or("").to_lowercase();
	let volts = voltage_in_label(&label).unwrap_or_else(|| {
		let by_system = if voltage >= 40.0 {
			48.0
		} else if voltage >= 20.0 {
			24.0
		} else {
			12.0
		};
		// A declared 12V or none says nothing an inverter on this system didn't already.
		dc_input_volts(device).filter(|volts| *volts != 12.0 && *volts != 0.0).unwrap_or(by_system)
	});
	let current_a = (watts / volts).ceil();
	let detail = format!("Ground sized for {}: {}W ÷ {}V = {}A (no efficiency derating for safety ground)", node_label(device, "inverter"), number_to_string(watts), number_to_string(volts), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::DeviceRating })
}

/// The rules for a wire that's a safety ground.
pub(super) fn safety_ground(wire: &Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	if !inputs.is_ground {
		return None;
	}
	main_ground(wire, inputs).or_else(|| device_ground(find_node(inputs.view, protection.protected?)?, inputs))
}
