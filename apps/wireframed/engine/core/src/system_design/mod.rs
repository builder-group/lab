//! `design_system` and `design_alternatives`: from a description of a system to its parts and wiring.

pub mod alternatives;
pub mod design;
pub mod input;
pub mod netlist;
pub mod pick;
pub mod plan;

use serde::Serialize;

use input::DesignInput;
use plan::{DesignError, Plan};

#[derive(Serialize)]
struct DesignOutcome<'a> {
	#[serde(skip_serializing_if = "Option::is_none")]
	plan: Option<&'a Plan>,
	#[serde(skip_serializing_if = "Option::is_none")]
	error: Option<&'a DesignError>,
}

fn parse(export: &str, input_json: &str) -> Result<DesignInput, String> {
	serde_json::from_str(input_json).map_err(|error| format!("{export}: malformed JSON: {error}"))
}

pub fn design_system(input_json: &str) -> Result<String, String> {
	let input = parse("design_system", input_json)?;
	let outcome = design::design(&input);
	let (plan, error) = match &outcome {
		Ok((plan, _)) => (Some(plan), None),
		Err(error) => (None, Some(error)),
	};
	Ok(serde_json::to_string(&DesignOutcome { plan, error }).expect("a plan always serializes"))
}

pub fn design_alternatives(input_json: &str) -> Result<String, String> {
	let input = parse("design_alternatives", input_json)?;
	alternatives::design_alternatives(&input)
}
