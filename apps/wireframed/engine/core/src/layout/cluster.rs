//! Groups nodes into clusters that layout then places together: what's joined by a direct wire or attached to something
//! stays together, then well-connected nodes of the same zone merge, then whatever is left small looks for company.

use crate::diagram::DiagramNode;
use crate::jsinterop::{compare_strings, value_is_truthy};
use crate::layout::classify::ZoneMap;
use crate::layout::coords::Zone;
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::RWire;

/// Clusters don't merge past this many nodes, except where nothing else connects them.
const LARGEST_CLUSTER: usize = 8;
/// A cluster this small is worth merging into something.
const SMALL_CLUSTER: usize = 2;
/// With more connected clusters than this, zones stop mattering and the smallest keep merging.
const MANY_CLUSTERS: usize = 16;
/// Nodes of one component wired together count as a pair or a chain, up to this many neighbours each.
const MOST_SAME_COMPONENT_NEIGHBOURS: usize = 2;
/// A weight of at least this means two clusters are wired together. Merging leaves only whole numbers.
const WIRED: f64 = 1.0;

const SHARED_NEIGHBOUR_SCORE: f64 = 0.25;
/// Extra for being wired together and having neighbours in common as well.
const WIRED_AND_SHARED_BONUS: f64 = 0.5;

/// The working state. There's a slot for each node, then one for each preset group, so slots can be held by either.
struct Clustering {
	/// The members of each slot, ascending, or `None` once it has merged into another.
	clusters: Vec<Option<Vec<usize>>>,
	/// How many wires join each pair of slots.
	weights: Vec<Vec<f64>>,
	/// The rank of each node's zone. Preset groups have none.
	zone_ranks: Vec<usize>,
	is_preset: Vec<bool>,
}

impl Clustering {
	/// The slots still holding a cluster, ascending.
	fn live(&self) -> Vec<usize> {
		(0..self.clusters.len()).filter(|&slot| self.clusters[slot].is_some()).collect()
	}

	fn size(&self, slot: usize) -> usize {
		self.clusters[slot].as_ref().map_or(0, Vec::len)
	}

	fn is_wired(&self, a: usize, b: usize) -> bool {
		self.weights[a][b] >= WIRED
	}

	/// How many other live clusters are wired to both.
	fn shared_neighbours(&self, a: usize, b: usize) -> usize {
		self.live().into_iter().filter(|&other| other != a && other != b && self.is_wired(a, other) && self.is_wired(b, other)).count()
	}

	/// The zone rank most of a cluster's nodes have, the lowest on a tie. `None` for anything without nodes.
	fn dominant_rank(&self, slot: usize) -> Option<usize> {
		let members = self.clusters[slot].as_ref()?;
		let mut counts = [0usize; Zone::ORDER.len() + 1];
		for &member in members {
			counts[self.zone_ranks[member]] += 1;
		}
		let mut dominant = None;
		let mut most = 0;
		for (rank, &count) in counts.iter().enumerate() {
			if count > most {
				most = count;
				dominant = Some(rank);
			}
		}
		dominant
	}

	/// Merges into the lower slot, adding up weights to everything else. A slot already merged away does nothing.
	fn merge(&mut self, a: usize, b: usize) {
		let (low, high) = (a.min(b), a.max(b));
		let Some(moved) = self.clusters[high].take() else { return };
		if let Some(kept) = &mut self.clusters[low] {
			kept.extend(moved);
			kept.sort_unstable();
		}
		for other in 0..self.weights.len() {
			if other == low || other == high {
				continue;
			}
			let combined = self.weights[high][other] + self.weights[low][other];
			self.weights[low][other] = combined;
			self.weights[other][low] = combined;
			self.weights[high][other] = 0.0;
			self.weights[other][high] = 0.0;
		}
		self.weights[low][high] = 0.0;
		self.weights[high][low] = 0.0;
	}

	/// The live cluster holding this node. It's in one unless the slots are inconsistent, and then it stands for itself.
	fn cluster_of(&self, node: usize) -> usize {
		self.live().into_iter().find(|&slot| self.clusters[slot].as_ref().is_some_and(|members| members.contains(&node))).unwrap_or(node)
	}

	/// Merges whichever pair scores best until none can: wired together or sharing neighbours, in the same zone, and
	/// together small enough. The first pair found keeps a tie.
	fn merge_by_affinity(&mut self) {
		let mut live = self.live();
		while !live.is_empty() {
			let mut best: Option<(usize, usize, f64)> = None;
			for (at, &a) in live.iter().enumerate() {
				for &b in &live[at + 1..] {
					if self.is_preset[a] || self.is_preset[b] {
						continue;
					}
					let weight = self.weights[a][b];
					let shared = self.shared_neighbours(a, b);
					if weight < WIRED && shared == 0 {
						continue;
					}
					if self.size(a) + self.size(b) > LARGEST_CLUSTER || self.dominant_rank(a) != self.dominant_rank(b) {
						continue;
					}
					let bonus = if weight >= WIRED && shared > 0 { WIRED_AND_SHARED_BONUS } else { 0.0 };
					let score = weight + shared as f64 * SHARED_NEIGHBOUR_SCORE + bonus;
					if best.is_none_or(|(_, _, best_score)| score > best_score) {
						best = Some((a, b, score));
					}
				}
			}
			let Some((a, b, _)) = best else { break };
			self.merge(a, b);
			live = self.live();
		}
	}

	/// Takes the smallest cluster that can still change and merges it with its best partner, repeatedly. This stops
	/// outright at the first cluster with no partner and no preset group nearby, however many others are left.
	fn absorb_small_clusters(&mut self) {
		let mut settled = vec![false; self.clusters.len()];
		loop {
			let live = self.live();
			let connected: Vec<usize> =
				live.iter().copied().filter(|&slot| !self.is_preset[slot] && live.iter().any(|&other| other != slot && self.is_wired(slot, other))).collect();
			let small: Vec<usize> = connected.iter().copied().filter(|&slot| self.size(slot) <= SMALL_CLUSTER && !settled[slot]).collect();
			if connected.len() <= MANY_CLUSTERS && small.is_empty() {
				return;
			}
			let mut candidates = if small.is_empty() { connected.iter().copied().filter(|&slot| !settled[slot]).collect() } else { small };
			js_sort_by(&mut candidates, |&right, &left| (self.size(right), right) < (self.size(left), left));
			let Some(&current) = candidates.first() else { return };

			let few_clusters = connected.len() <= MANY_CLUSTERS;
			let mut partners: Vec<usize> = live
				.iter()
				.copied()
				.filter(|&slot| {
					slot != current
						&& !self.is_preset[slot]
						&& self.is_wired(current, slot)
						&& (!few_clusters || self.dominant_rank(slot) == self.dominant_rank(current))
				})
				.collect();
			js_sort_by(&mut partners, |&right, &left| {
				let (right_weight, left_weight) = (self.weights[current][right], self.weights[current][left]);
				if right_weight != left_weight {
					return right_weight > left_weight;
				}
				let (right_shared, left_shared) = (self.shared_neighbours(current, right), self.shared_neighbours(current, left));
				if right_shared != left_shared {
					return right_shared > left_shared;
				}
				right < left
			});
			if let Some(&partner) = partners.first() {
				self.merge(current, partner);
				continue;
			}

			// With no partner of its own, a cluster near a preset group joins what else is near that group.
			let presets_nearby: Vec<usize> = live.iter().copied().filter(|&slot| self.is_preset[slot] && self.is_wired(current, slot)).collect();
			if presets_nearby.is_empty() {
				return;
			}
			let mut neighbours_of_presets: Vec<(usize, usize)> = live
				.iter()
				.copied()
				.filter(|&slot| slot != current && !self.is_preset[slot])
				.filter_map(|slot| {
					let count = presets_nearby.iter().filter(|&&preset| self.is_wired(slot, preset)).count();
					(count > 0).then_some((slot, count))
				})
				.collect();
			js_sort_by(&mut neighbours_of_presets, |&(right, right_count), &(left, left_count)| {
				if right_count != left_count {
					return right_count > left_count;
				}
				(self.size(right), right) < (self.size(left), left)
			});
			match neighbours_of_presets.first() {
				Some(&(neighbour, _)) if self.size(neighbour) + self.size(current) <= LARGEST_CLUSTER => self.merge(current, neighbour),
				_ => settled[current] = true,
			}
		}
	}

	/// Small clusters wired to nothing all go into one, whatever size that makes it.
	fn gather_isolated(&mut self) {
		let live = self.live();
		let isolated: Vec<usize> = live
			.iter()
			.copied()
			.filter(|&slot| !self.is_preset[slot] && self.size(slot) <= SMALL_CLUSTER && !live.iter().any(|&other| other != slot && self.is_wired(slot, other)))
			.collect();
		if let Some((&first, rest)) = isolated.split_first() {
			for &slot in rest {
				self.merge(first, slot);
			}
		}
	}
}

/// Nodes attached to another, which have to end up with it.
fn attachment_pairs(nodes: &[&DiagramNode], index_of: &JsMap<&str, usize>) -> Vec<(usize, usize)> {
	let mut pairs = Vec::new();
	for node in nodes {
		let Some(attached_to) = node.data.extra.get("attachedToId").filter(|value| value_is_truthy(value)) else { continue };
		let (Some(&own), Some(&other)) = (index_of.get(node.id.as_str()), index_of.get(attached_to.as_str().unwrap_or_default())) else { continue };
		if own < nodes.len() && other < nodes.len() {
			pairs.push((own, other));
		}
	}
	pairs
}

/// Wired nodes of one component with few such neighbours, a pair or a chain of them, which have to end up together.
fn same_component_pairs(nodes: &[&DiagramNode], wires: &[RWire], index_of: &JsMap<&str, usize>) -> Vec<(usize, usize)> {
	let node_count = nodes.len();
	let mut same_component: Vec<JsSet<usize>> = vec![JsSet::default(); node_count];
	for wire in wires {
		let (Some(&source), Some(&target)) = (index_of.get(wire.source_node_id.as_str()), index_of.get(wire.target_node_id.as_str())) else { continue };
		if source >= node_count || target >= node_count || source == target {
			continue;
		}
		let component = nodes[source].data.component_id.as_deref().filter(|id| !id.is_empty());
		if component.is_some() && component == nodes[target].data.component_id.as_deref() {
			same_component[source].insert(target);
			same_component[target].insert(source);
		}
	}
	let mut pairs = Vec::new();
	for (node, neighbours) in same_component.iter().enumerate() {
		if neighbours.len() > MOST_SAME_COMPONENT_NEIGHBOURS {
			continue;
		}
		for &neighbour in neighbours {
			if node < neighbour && same_component[neighbour].len() <= MOST_SAME_COMPONENT_NEIGHBOURS {
				pairs.push((node, neighbour));
			}
		}
	}
	pairs
}

/// The clusters of these nodes as node ids, largest first, then by first id.
///
/// `preset_groups` are clusters decided already: they pull on what's wired to them but never merge and aren't returned.
/// A wire with an end in `excluded` counts for nothing, except as joining two nodes of one component.
pub fn cluster_nodes(nodes: &[&DiagramNode], wires: &[RWire], zones: &ZoneMap, excluded: &JsSet<String>, preset_groups: &[Vec<String>]) -> Vec<Vec<String>> {
	let node_count = nodes.len();
	let slot_count = node_count + preset_groups.len();

	let mut index_of: JsMap<&str, usize> = JsMap::default();
	for (index, node) in nodes.iter().enumerate() {
		index_of.insert(&node.id, index);
	}
	for (group, members) in preset_groups.iter().enumerate() {
		for member in members {
			index_of.entry(member.as_str()).or_insert(node_count + group);
		}
	}

	let mut state = Clustering {
		clusters: (0..slot_count).map(|slot| Some(vec![slot])).collect(),
		weights: vec![vec![0.0; slot_count]; slot_count],
		zone_ranks: nodes.iter().map(|node| zones.get(&node.id).map_or(Zone::ORDER.len(), |zone| zone.rank())).collect(),
		is_preset: (0..slot_count).map(|slot| slot >= node_count).collect(),
	};

	let mut pairs = Vec::new();
	for wire in wires {
		if wire.source_node_id == wire.target_node_id || excluded.contains(&wire.source_node_id) || excluded.contains(&wire.target_node_id) {
			continue;
		}
		let (Some(&source), Some(&target)) = (index_of.get(wire.source_node_id.as_str()), index_of.get(wire.target_node_id.as_str())) else { continue };
		if source == target {
			continue;
		}
		state.weights[source][target] += 1.0;
		state.weights[target][source] = state.weights[source][target];
		if wire.connection_type.as_deref() == Some("direct") && source < node_count && target < node_count {
			pairs.push((source, target));
		}
	}
	pairs.extend(attachment_pairs(nodes, &index_of));
	pairs.extend(same_component_pairs(nodes, wires, &index_of));

	for (a, b) in pairs {
		let (a, b) = (state.cluster_of(a), state.cluster_of(b));
		if a != b {
			state.merge(a, b);
		}
	}
	state.merge_by_affinity();
	state.absorb_small_clusters();
	state.gather_isolated();

	let mut clusters: Vec<Vec<String>> = state
		.live()
		.into_iter()
		.filter(|&slot| !state.is_preset[slot])
		.filter_map(|slot| state.clusters[slot].as_ref())
		.map(|members| members.iter().map(|&member| nodes[member].id.clone()).collect())
		.collect();
	js_sort_by(&mut clusters, |right: &Vec<String>, left: &Vec<String>| {
		if right.len() != left.len() {
			return right.len() > left.len();
		}
		let first = |cluster: &'_ Vec<String>| cluster.first().cloned().unwrap_or_default();
		compare_strings(&first(right), &first(left)).is_lt()
	});
	clusters
}
