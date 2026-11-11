//! The layout zones and their order, and where nodes go on an axis given the order wires put them in.

use std::cmp::Ordering;
use std::collections::VecDeque;

use serde::Serialize;

use crate::jsinterop::{compare_strings, math_max, math_min};
use crate::layout::areas::OffsetPair;
use crate::layout::pack::AlignedPair;
use crate::routing::geometry::node_aabb;
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by, sort_numbers};
use crate::routing::model::RNode;

/// Node positions on one axis.
pub type Positions = JsMap<String, f64>;

/// Rounds of pulling nodes towards where their wires want them.
const OFFSET_ROUNDS: usize = 4;

/// A part of the system that layout groups nodes by. Declaration order is the order zones are laid out and tried in.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Zone {
	Battery,
	SolarEngineCharging,
	Solar,
	EngineCharging,
	Shore,
	Ac,
	DcLoads,
	Monitoring,
	Ground,
	Distribution,
	InverterDistribution,
}

impl Zone {
	pub const ORDER: [Zone; 11] = [
		Zone::Battery,
		Zone::SolarEngineCharging,
		Zone::Solar,
		Zone::EngineCharging,
		Zone::Shore,
		Zone::Ac,
		Zone::DcLoads,
		Zone::Monitoring,
		Zone::Ground,
		Zone::Distribution,
		Zone::InverterDistribution,
	];

	pub fn as_str(self) -> &'static str {
		match self {
			Zone::Battery => "battery",
			Zone::SolarEngineCharging => "solar-engine-charging",
			Zone::Solar => "solar",
			Zone::EngineCharging => "engine-charging",
			Zone::Shore => "shore",
			Zone::Ac => "ac",
			Zone::DcLoads => "dc-loads",
			Zone::Monitoring => "monitoring",
			Zone::Ground => "ground",
			Zone::Distribution => "distribution",
			Zone::InverterDistribution => "inverter-distribution",
		}
	}

	pub fn from_name(name: &str) -> Option<Zone> {
		Zone::ORDER.into_iter().find(|zone| zone.as_str() == name)
	}

	/// Where this zone comes in [`Zone::ORDER`]. Lower wins a tie between zones.
	pub fn rank(self) -> usize {
		self as usize
	}
}

/// The rank of a zone by name. Anything that isn't a zone ranks after all of them.
pub fn zone_rank(name: &str) -> usize {
	Zone::from_name(name).map_or(Zone::ORDER.len(), Zone::rank)
}

pub(crate) fn position_or_zero(positions: &Positions, id: &str) -> f64 {
	positions.get(id).copied().unwrap_or(0.0)
}

pub(crate) fn largest(values: impl IntoIterator<Item = f64>) -> f64 {
	values.into_iter().fold(f64::NEG_INFINITY, math_max)
}

/// Where each node comes in a chain of [`AlignedPair`]s on one axis: the longest path to it. Stronger pairs go first, and a
/// pair that would close a loop is ignored.
pub(crate) fn ranks_along(ids: &[&str], aligned_pairs: &[AlignedPair], along_y: bool) -> Positions {
	let known: JsSet<&str> = ids.iter().copied().collect();
	let mut pairs: Vec<&AlignedPair> = aligned_pairs
		.iter()
		.filter(|pair| pair.keeps_y == along_y && known.contains(pair.first.as_str()) && known.contains(pair.second.as_str()))
		.collect();
	js_sort_by(&mut pairs, |right, left| if right.soft == left.soft { left.weight < right.weight } else { !right.soft });

	let mut reachable: JsMap<&str, JsSet<&str>> = JsMap::default();
	let mut incoming: JsMap<&str, usize> = JsMap::default();
	let mut outgoing: JsMap<&str, Vec<&str>> = JsMap::default();
	for pair in pairs {
		let (first, second) = (pair.first.as_str(), pair.second.as_str());
		if first == second || reachable.get(second).is_some_and(|reached| reached.contains(first)) {
			continue;
		}
		let beyond = reachable.get(second).cloned();
		for (node, reached) in reachable.iter_mut() {
			if *node != first && reached.contains(first) {
				reached.insert(second);
				reached.extend(beyond.iter().flatten().copied());
			}
		}
		let reached = reachable.entry(first).or_default();
		reached.insert(second);
		reached.extend(beyond.iter().flatten().copied());
		*incoming.entry(second).or_insert(0) += 1;
		outgoing.entry(first).or_default().push(second);
	}

	let mut ranks = Positions::default();
	let mut queue: VecDeque<&str> = VecDeque::new();
	for &id in &known {
		if !incoming.contains_key(id) {
			ranks.insert(id.to_string(), 0.0);
			queue.push_back(id);
		}
	}
	while let Some(id) = queue.pop_front() {
		let next_rank = ranks.get(id).map_or(1.0, |rank| rank + 1.0);
		for &next in outgoing.get(id).into_iter().flatten() {
			let rank = math_max(position_or_zero(&ranks, next), next_rank);
			ranks.insert(next.to_string(), rank);
			let waiting = incoming.get(next).copied().unwrap_or(1);
			incoming.insert(next, waiting.saturating_sub(1));
			if waiting < 2 {
				queue.push_back(next);
			}
		}
	}
	for &id in &known {
		if !ranks.contains_key(id) {
			ranks.insert(id.to_string(), 0.0);
		}
	}
	ranks
}

struct Neighbour<'a> {
	offset: f64,
	weight: f64,
	id: &'a str,
}

pub(crate) fn size_on_axis(node: &RNode, along_y: bool) -> f64 {
	let bounds = node_aabb(node, 0.0);
	if along_y { bounds.height } else { bounds.width }
}

/// Each rank of nodes one after another on one axis, then each node nudged towards what its [`OffsetPair`]s want, without
/// leaving the room its [`AlignedPair`]s give it.
pub(crate) fn positions_along(nodes: &[&RNode], offset_pairs: &[OffsetPair], aligned_pairs: &[AlignedPair], spacing: f64, ranks: &Positions, along_y: bool) -> Positions {
	let rank_of = |node: &RNode| position_or_zero(ranks, &node.id) as i64;
	let mut layers: JsMap<i64, Vec<&RNode>> = JsMap::default();
	for node in nodes {
		layers.entry(rank_of(node)).or_default().push(node);
	}
	let mut sorted_ranks: Vec<i64> = layers.keys().copied().collect();
	js_sort_by(&mut sorted_ranks, |right, left| right < left);
	let mut layer_positions: JsMap<i64, f64> = JsMap::default();
	let mut next_layer = 0.0;
	for rank in sorted_ranks {
		let extent = largest(layers[&rank].iter().map(|node| size_on_axis(node, along_y)));
		layer_positions.insert(rank, next_layer);
		next_layer += spacing + extent;
	}
	let mut positions = Positions::default();
	for node in nodes {
		positions.insert(node.id.clone(), layer_positions.get(&rank_of(node)).copied().unwrap_or(0.0));
	}

	let offset_pairs: Vec<&OffsetPair> = offset_pairs.iter().filter(|pair| pair.along_y == along_y).collect();
	if offset_pairs.is_empty() {
		return positions;
	}
	let mut neighbours: JsMap<&str, Vec<Neighbour>> = JsMap::default();
	for pair in offset_pairs {
		if !(positions.contains_key(&pair.first) && positions.contains_key(&pair.second)) {
			continue;
		}
		neighbours.entry(&pair.second).or_default().push(Neighbour { offset: pair.offset, weight: pair.weight, id: &pair.first });
		neighbours.entry(&pair.first).or_default().push(Neighbour { offset: -pair.offset, weight: pair.weight, id: &pair.second });
	}
	let mut by_id: JsMap<&str, &RNode> = JsMap::default();
	for node in nodes {
		by_id.insert(&node.id, node);
	}
	let mut before: JsMap<&str, Vec<&str>> = JsMap::default();
	let mut after: JsMap<&str, Vec<&str>> = JsMap::default();
	for pair in aligned_pairs {
		if pair.keeps_y == along_y && by_id.contains_key(pair.first.as_str()) && by_id.contains_key(pair.second.as_str()) {
			before.entry(&pair.second).or_default().push(&pair.first);
			after.entry(&pair.first).or_default().push(&pair.second);
		}
	}

	let mut order = nodes.to_vec();
	let wire_count = |node: &RNode| neighbours.get(node.id.as_str()).map_or(0, Vec::len);
	js_sort_by(&mut order, |right, left| match wire_count(left).cmp(&wire_count(right)) {
		Ordering::Less => true,
		Ordering::Greater => false,
		Ordering::Equal => compare_strings(&right.id, &left.id) == Ordering::Less,
	});
	for _ in 0..OFFSET_ROUNDS {
		let mut changed = false;
		for node in &order {
			let id = node.id.as_str();
			let mut wanted: Vec<f64> = Vec::new();
			for neighbour in neighbours.get(id).into_iter().flatten() {
				let Some(&position) = positions.get(neighbour.id) else {
					continue;
				};
				// A weight counts as many votes as it takes to reach it.
				if neighbour.weight > 0.0 {
					let mut votes = 0.0;
					loop {
						wanted.push(position + neighbour.offset);
						votes += 1.0;
						if !(votes < neighbour.weight) {
							break;
						}
					}
				}
			}
			if wanted.is_empty() {
				continue;
			}
			sort_numbers(&mut wanted);
			let median = wanted[wanted.len() >> 1];
			let mut lowest = f64::NEG_INFINITY;
			for &other in before.get(id).into_iter().flatten() {
				if let Some(other_node) = by_id.get(other) {
					lowest = math_max(lowest, spacing + (position_or_zero(&positions, other) + size_on_axis(other_node, along_y)));
				}
			}
			let mut highest = f64::INFINITY;
			for &other in after.get(id).into_iter().flatten() {
				if by_id.contains_key(other) {
					highest = math_min(highest, position_or_zero(&positions, other) - spacing - size_on_axis(node, along_y));
				}
			}
			if lowest > highest {
				lowest = position_or_zero(&positions, id);
				highest = lowest;
			}
			let position = math_min(math_max(median, lowest), highest);
			if position_or_zero(&positions, id) != position {
				positions.insert(id.to_string(), position);
				changed = true;
			}
		}
		if !changed {
			break;
		}
	}
	positions
}
