//! Finding a concept's property in a node's panel. Interpreting a found property is in `property_values`.

use serde::{Deserialize, Serialize};

use crate::diagram::{ComponentProperty, NodeData};
use crate::jsinterop::{parse_float, value_to_string};
use crate::tables::property_registry::{self, Concept, property_id};

struct Candidate {
	at: usize,
	name: String,
	value: String,
}

fn lowercase_all(properties: &[ComponentProperty]) -> Vec<Candidate> {
	properties.iter().enumerate().map(|(at, property)| Candidate { at, name: property.name.to_lowercase(), value: property_text(property).to_lowercase() }).collect()
}

/// A property id without the `-<digits>-<suffix>` that repeated instances of a property add.
pub fn base_id(id: &str) -> &str {
	let bytes = id.as_bytes();
	let suffix = bytes.iter().rev().take_while(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit()).count();
	let Some(dash) = id.len().checked_sub(suffix + 1).filter(|at| suffix > 0 && bytes[*at] == b'-') else {
		return id;
	};
	let digits = bytes[..dash].iter().rev().take_while(|byte| byte.is_ascii_digit()).count();
	if digits == 0 || dash == digits || bytes[dash - digits - 1] != b'-' {
		return id;
	}
	&id[..dash - digits - 1]
}

fn contains_any(text: &str, fragments: &[&str]) -> bool {
	fragments.iter().any(|fragment| !fragment.is_empty() && text.contains(fragment))
}

fn passes_exclusions(candidate: &Candidate, concept: &Concept) -> bool {
	!contains_any(&candidate.name, concept.name_excludes) && !contains_any(&candidate.value, concept.value_excludes)
}

/// Which property in a panel holds this concept, if any. `whole_ids` compares ids as they are, not by their base.
pub fn find_concept_property(properties: &[ComponentProperty], concept: &Concept, whole_ids: bool) -> Option<usize> {
	for exact in concept.exact_ids {
		let matches = |property: &ComponentProperty| if whole_ids { property.id == *exact } else { base_id(&property.id) == *exact };
		if let Some(at) = properties.iter().position(matches) {
			return Some(at);
		}
	}
	let candidates = lowercase_all(properties);
	for group in concept.name_all_of {
		for candidate in &candidates {
			if group.iter().all(|fragment| candidate.name.contains(fragment)) && passes_exclusions(candidate, concept) {
				return Some(candidate.at);
			}
		}
	}
	for fragment in concept.name_any {
		for candidate in &candidates {
			if !fragment.is_empty() && candidate.name.contains(fragment) && passes_exclusions(candidate, concept) {
				return Some(candidate.at);
			}
		}
	}
	for fragment in concept.value_any {
		if fragment.is_empty() {
			return None;
		}
		if let Some(candidate) = candidates.iter().find(|candidate| candidate.value.contains(fragment)) {
			return Some(candidate.at);
		}
	}
	None
}

/// Where a concept's row is in the panel. An unknown concept is in no panel.
pub fn concept_index(properties: &[ComponentProperty], concept_name: &str, whole_ids: bool) -> Option<usize> {
	find_concept_property(properties, property_registry::concept(concept_name)?, whole_ids)
}

/// The panel row for a concept.
pub fn concept_property<'a>(properties: &'a [ComponentProperty], concept_name: &str, whole_ids: bool) -> Option<&'a ComponentProperty> {
	Some(&properties[concept_index(properties, concept_name, whole_ids)?])
}

/// One end of a concept's range.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum RangeEnd {
	Min,
	Max,
}

/// A concept's number. With `range_end`, the ids for that end are tried first and the concept's own row second. Without,
/// the row comes first, and the concept's usual end second.
pub fn concept_number(properties: &[ComponentProperty], concept_name: &str, whole_ids: bool, range_end: Option<RangeEnd>) -> Option<f64> {
	let concept = property_registry::concept(concept_name);
	let number_at = |ids: &[&str]| {
		ids.iter().find_map(|id| {
			let at = properties.iter().position(|property| if whole_ids { property.id == *id } else { base_id(&property.id) == *id })?;
			property_number(&properties[at])
		})
	};
	let ids_for = |end: RangeEnd, concept: &Concept| if end == RangeEnd::Max { concept.range_high_ids } else { concept.range_low_ids };

	if let (Some(end), Some(concept)) = (range_end, concept)
		&& concept.kind != 2
		&& let Some(number) = number_at(ids_for(end, concept))
	{
		return Some(number);
	}
	if let Some(number) = concept_property(properties, concept_name, whole_ids).and_then(property_number) {
		return Some(number);
	}
	match (range_end, concept) {
		(None, Some(concept)) if concept.kind != 2 => number_at(ids_for(if concept.kind == 1 { RangeEnd::Max } else { RangeEnd::Min }, concept)),
		_ => None,
	}
}

/// The number a property's value reads as: `parseFloat(String(value))`, if finite.
pub fn property_number(property: &ComponentProperty) -> Option<f64> {
	Some(parse_float(&property_text(property))).filter(|number| number.is_finite())
}

/// `String(value)`, with a missing value the text JavaScript gives it.
pub fn property_text(property: &ComponentProperty) -> String {
	property.value.as_ref().map_or_else(|| "undefined".to_string(), value_to_string)
}

/// A concept's text, trimmed, if there is any left.
pub fn concept_text(properties: &[ComponentProperty], concept_name: &str, whole_ids: bool) -> Option<String> {
	let text = property_text(concept_property(properties, concept_name, whole_ids)?);
	let trimmed = text.trim();
	(!trimmed.is_empty()).then(|| trimmed.to_string())
}

/// What `read_concept` is asked: a node's data, and which concept to read from it.
#[derive(Deserialize)]
pub struct Request {
	data: NodeData,
	concept: String,
	#[serde(rename = "exactIds", default)]
	exact_ids: bool,
	#[serde(rename = "rangeEnd", default)]
	range_end: Option<String>,
}

#[derive(Serialize)]
pub struct ConceptReading {
	index: Option<usize>,
	numeric: Option<f64>,
	text: Option<String>,
}

pub fn read_concept(request: &Request) -> Result<ConceptReading, String> {
	let range_end = match request.range_end.as_deref() {
		None => None,
		Some("min") => Some(RangeEnd::Min),
		Some("max") => Some(RangeEnd::Max),
		Some(other) => return Err(format!("read_concept: no range end {other:?}")),
	};
	let properties = &request.data.properties;
	Ok(ConceptReading {
		index: concept_index(properties, &request.concept, request.exact_ids),
		numeric: concept_number(properties, &request.concept, request.exact_ids, range_end),
		text: concept_text(properties, &request.concept, request.exact_ids),
	})
}

/// Finds a row by a rule named by the app, or says there's no such rule.
pub fn locate_property(properties: &[ComponentProperty], locator: &str) -> Option<Option<usize>> {
	let rule: fn(&ComponentProperty) -> bool = match locator {
		"fuse-rating" => is_fuse_rating,
		"distributor-rated-current" => is_distributor_rated_current,
		"device-ceiling" => is_device_ceiling,
		_ => return None,
	};
	Some(properties.iter().position(rule))
}

/// A fuse's own rating, and not the most it could take.
pub fn is_fuse_rating(property: &ComponentProperty) -> bool {
	let name = property.name.to_lowercase();
	if property.id == property_id("MAX_RATING") || property.id == property_id("MAX_CIRCUIT_RATING") || name.contains("max rating") || name.contains("max current") {
		return false;
	}
	property.id == property_id("RATED_CURRENT")
		|| property.id == "rating"
		|| name == "rating"
		|| name.contains("rated current")
		|| (name.contains("rated") && name.contains("current"))
		|| name.contains("amp")
}

fn is_distributor_rated_current(property: &ComponentProperty) -> bool {
	let name = property.name.to_lowercase();
	property.id == property_id("MAX_RATING") || property.id == property_id("RATED_CURRENT") || ["max rating", "rated", "current", "amp"].iter().any(|word| name.contains(word))
}

fn is_device_ceiling(property: &ComponentProperty) -> bool {
	let id = base_id(&property.id);
	id == property_id("MAX_RATING") || id == property_id("RATED_CURRENT")
}
