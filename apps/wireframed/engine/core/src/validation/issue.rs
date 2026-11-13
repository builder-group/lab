//! What a validation rule reports, serialized as the app reads it.

use serde::{Deserialize, Serialize};

use crate::jsinterop::compare_strings;
use crate::tables::validation_rules::{VALIDATION_RULES, ValidationRule};

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct ActionButton {
	pub label: String,
	pub action: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct WireSizeFix {
	#[serde(rename = "wireId")]
	pub wire_id: String,
	pub mm2: f64,
}

/// A change the app can apply for the user.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "type")]
pub enum AutoFix {
	#[serde(rename = "set-wire-size")]
	SetWireSize {
		#[serde(rename = "wireIds")]
		wire_ids: Vec<String>,
		mm2: f64,
		#[serde(skip_serializing_if = "Option::is_none")]
		owned: Option<bool>,
	},
	#[serde(rename = "set-wire-sizes")]
	SetWireSizes { fixes: Vec<WireSizeFix> },
	#[serde(rename = "open-cable-runs")]
	OpenCableRuns,
	#[serde(rename = "set-fuse-rating")]
	SetFuseRating {
		#[serde(rename = "nodeId")]
		node_id: String,
		rating: f64,
	},
	#[serde(rename = "set-node-property")]
	SetNodeProperty {
		#[serde(rename = "nodeId")]
		node_id: String,
		#[serde(rename = "propertyId")]
		property_id: String,
		value: String,
	},
	#[serde(rename = "set-distributor-fuse")]
	SetDistributorFuse {
		#[serde(rename = "nodeId")]
		node_id: String,
		#[serde(rename = "slotIndex")]
		slot_index: u32,
		rating: f64,
	},
	#[serde(rename = "set-parallel-strand-count")]
	SetParallelStrandCount {
		#[serde(rename = "wireId")]
		wire_id: String,
		count: u32,
	},
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct StrandStepper {
	#[serde(rename = "wireId")]
	pub wire_id: String,
	#[serde(rename = "currentCount")]
	pub current_count: u32,
	#[serde(rename = "suggestedCount")]
	pub suggested_count: u32,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Issue {
	pub id: String,
	#[serde(rename = "ruleId")]
	pub rule_id: String,
	#[serde(rename = "instanceKey")]
	pub instance_key: String,
	pub severity: String,
	pub category: String,
	pub title: String,
	pub message: String,
	pub explanation: String,
	#[serde(rename = "relatedNodeIds")]
	pub related_node_ids: Vec<String>,
	#[serde(rename = "relatedWireIds")]
	pub related_wire_ids: Vec<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub dismissed: Option<bool>,
	#[serde(rename = "imageUrl", skip_serializing_if = "Option::is_none")]
	pub image_url: Option<String>,
	#[serde(rename = "actionButton", skip_serializing_if = "Option::is_none")]
	pub action_button: Option<ActionButton>,
	#[serde(rename = "detailLabel", skip_serializing_if = "Option::is_none")]
	pub detail_label: Option<String>,
	#[serde(rename = "detailItems", skip_serializing_if = "Option::is_none")]
	pub detail_items: Option<Vec<String>>,
	#[serde(rename = "autoFix", skip_serializing_if = "Option::is_none")]
	pub auto_fix: Option<AutoFix>,
	#[serde(rename = "strandStepper", skip_serializing_if = "Option::is_none")]
	pub strand_stepper: Option<StrandStepper>,
	#[serde(rename = "coveredBy", skip_serializing_if = "Option::is_none")]
	pub covered_by: Option<String>,
}

fn rule(id: &str) -> &'static ValidationRule {
	VALIDATION_RULES.iter().find(|rule| rule.id == id).expect("a rule reports only under its own id")
}

/// Ids in sorted order, comma-joined: how an instance key names what an issue is about, whatever order a rule found them in.
pub(crate) fn key_part(ids: &[String]) -> String {
	let mut sorted: Vec<&str> = ids.iter().map(String::as_str).collect();
	sorted.sort_by(|a, b| compare_strings(a, b));
	sorted.join(",")
}

impl Issue {
	pub fn new(rule_id: &str, message: String, related_node_ids: Vec<String>, related_wire_ids: Vec<String>) -> Issue {
		let rule = rule(rule_id);
		let instance_key = format!("{rule_id}|{}|{}", key_part(&related_node_ids), key_part(&related_wire_ids));
		Issue {
			id: String::new(),
			rule_id: rule_id.to_string(),
			instance_key,
			severity: rule.severity.to_string(),
			category: rule.category.to_string(),
			title: rule.title.to_string(),
			message,
			explanation: rule.explanation.to_string(),
			related_node_ids,
			related_wire_ids,
			dismissed: None,
			image_url: None,
			action_button: None,
			detail_label: None,
			detail_items: None,
			auto_fix: None,
			strand_stepper: None,
			covered_by: None,
		}
	}

	/// For a finding whose advice names the part in question, in place of the rule's own explanation.
	pub fn with_explanation(mut self, explanation: String) -> Issue {
		self.explanation = explanation;
		self
	}

	pub fn with_auto_fix(mut self, auto_fix: AutoFix) -> Issue {
		self.auto_fix = Some(auto_fix);
		self
	}

	/// Whether this rule's finding says all that `other` would, about the same wires, or failing wires the same first node.
	fn covers(&self, other: &Issue) -> bool {
		if !rule(&self.rule_id).supersedes.is_some_and(|replaced| replaced.contains(&other.rule_id.as_str())) {
			return false;
		}
		if !self.related_wire_ids.is_empty() && !other.related_wire_ids.is_empty() {
			return other.related_wire_ids.iter().any(|wire| self.related_wire_ids.contains(wire));
		}
		match (self.related_node_ids.first(), other.related_node_ids.first()) {
			(Some(mine), Some(theirs)) => mine == theirs,
			_ => false,
		}
	}
}

/// The first issue in the list that makes this one redundant.
pub fn covered_by<'a>(issues: &'a [Issue], issue: &Issue) -> Option<&'a Issue> {
	issues.iter().find(|other| other.covers(issue))
}
