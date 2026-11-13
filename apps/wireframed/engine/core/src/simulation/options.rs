//! What the user has chosen in a simulation: switch positions, set currents, and states for each device on a board.

use std::collections::HashMap;

use serde::Deserialize;

#[derive(Deserialize)]
struct SimulationArgs {
	#[serde(rename = "nodeStates", default)]
	node_states: Option<Vec<SimNodeState>>,
}

#[derive(Deserialize)]
struct SimNodeState {
	#[serde(rename = "nodeId")]
	node_id: String,
	#[serde(rename = "deviceId", default)]
	device_id: Option<String>,
	#[serde(default)]
	state: Option<String>,
	#[serde(default)]
	amps: Option<f64>,
}

/// A part's own choices.
#[derive(Clone, Debug, Default)]
pub struct NodeChoice {
	pub state: Option<String>,
	pub amps: Option<f64>,
}

/// Choices by node id. When a node appears twice, each field keeps the first usable value it was given.
#[derive(Debug, Default)]
pub struct Choices {
	pub nodes: HashMap<String, NodeChoice>,
	/// Node id, then device id, then state. A device entry without a state means nothing.
	pub devices: HashMap<String, HashMap<String, String>>,
}

impl Choices {
	pub fn parse(json: &str) -> Result<Choices, String> {
		let options: SimulationArgs = serde_json::from_str(json).map_err(|error| format!("simulate_energy_flow: malformed JSON: {error}"))?;
		let mut choices = Choices::default();
		for entry in options.node_states.into_iter().flatten() {
			match entry.device_id {
				Some(device_id) => {
					if let Some(state) = entry.state {
						choices.devices.entry(entry.node_id).or_default().entry(device_id).or_insert(state);
					}
				}
				None => {
					let choice = choices.nodes.entry(entry.node_id).or_default();
					if choice.state.is_none() {
						choice.state = entry.state;
					}
					if choice.amps.is_none() {
						// A negative or infinite current is no choice at all, and leaves room for a later entry.
						choice.amps = entry.amps.filter(|amps| amps.is_finite() && *amps >= 0.0);
					}
				}
			}
		}
		Ok(choices)
	}
}
