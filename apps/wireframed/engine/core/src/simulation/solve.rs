//! The currents around one group. Each wire is a conductance of 1, so currents share out over parallel paths as they would
//! between equal resistances. Terminals that hold the group up themselves, such as batteries, are joined by a weaker link
//! to a reference point, which is where whatever the group doesn't balance goes.

use std::collections::BTreeMap;

/// What links a terminal that holds its group up to the reference point.
const HOLDING_CONDUCTANCE: f64 = 0.01;

/// Parallel wires between two points, as one conductance.
struct Conductor {
	ends: (usize, usize),
	conductance: f64,
	wires: Vec<usize>,
}

impl Conductor {
	fn other_end(&self, at: usize) -> usize {
		if self.ends.0 == at { self.ends.1 } else { self.ends.0 }
	}
}

fn merge_parallel(wires: &[(usize, usize)]) -> Vec<Conductor> {
	let mut by_ends: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
	for (index, (from, to)) in wires.iter().enumerate() {
		if from != to {
			by_ends.entry(((*from).min(*to), (*from).max(*to))).or_default().push(index);
		}
	}
	by_ends.into_iter().map(|(ends, wires)| Conductor { ends, conductance: wires.len() as f64, wires }).collect()
}

/// A spanning forest over the points.
struct Forest {
	/// Each point's link towards its root.
	parent: Vec<Option<usize>>,
	is_root: Vec<bool>,
	/// Points in the order reached, parents before children.
	order: Vec<usize>,
}

fn spanning_forest(point_count: usize, conductors: &[Conductor], links_at: &[Vec<usize>], first_root: usize) -> Forest {
	let mut forest = Forest { parent: vec![None; point_count], is_root: vec![false; point_count], order: Vec::with_capacity(point_count) };
	let mut reached = vec![false; point_count];
	for root in std::iter::once(first_root).chain(0..point_count) {
		if root >= point_count || reached[root] {
			continue;
		}
		reached[root] = true;
		forest.is_root[root] = true;
		let mut next = forest.order.len();
		forest.order.push(root);
		while next < forest.order.len() {
			let at = forest.order[next];
			for link in &links_at[at] {
				let other = conductors[*link].other_end(at);
				if !reached[other] {
					reached[other] = true;
					forest.parent[other] = Some(*link);
					forest.order.push(other);
				}
			}
			next += 1;
		}
	}
	forest
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
	a.iter().zip(b).fold(-0.0, |sum, (x, y)| sum + x * y)
}

/// Solves for the point potentials by conjugate gradients, with the roots held at 0. Only needed where wires form loops.
fn potentials(injected: &[f64], conductors: &[Conductor], links_at: &[Vec<usize>], is_root: &[bool]) -> Vec<f64> {
	let count = injected.len();
	let mut solution = vec![0.0; count];
	let mut residual: Vec<f64> = injected.iter().zip(is_root).map(|(amps, root)| if *root { 0.0 } else { *amps }).collect();
	let mut direction = residual.clone();
	let mut applied = vec![0.0; count];
	let mut squared = dot(&residual, &residual);
	if squared == 0.0 {
		return solution;
	}
	let tolerance = squared * 1e-26;
	if squared <= tolerance {
		return solution;
	}
	for _ in 0..count * 2 + 100 {
		for at in 0..count {
			applied[at] = if is_root[at] {
				0.0
			} else {
				links_at[at].iter().fold(-0.0, |sum, link| {
					let conductor = &conductors[*link];
					sum + conductor.conductance * (direction[at] - direction[conductor.other_end(at)])
				})
			};
		}
		let curvature = dot(&direction, &applied);
		if count == 0 || curvature <= 0.0 {
			break;
		}
		let step = squared / curvature;
		for at in 0..count {
			solution[at] = step * direction[at] + solution[at];
			residual[at] -= step * applied[at];
		}
		let next_squared = dot(&residual, &residual);
		let scale = next_squared / squared;
		for at in 0..count {
			direction[at] = residual[at] + scale * direction[at];
		}
		squared = next_squared;
		if squared == 0.0 || squared <= tolerance {
			break;
		}
	}
	solution
}

/// The current along each wire of a group, positive from its first point to its second. `wires` joins points by index, and
/// `injected` is what each point takes in. Points that are `holding` take in nothing here: they're the balance.
pub fn wire_currents(wires: &[(usize, usize)], injected: &[f64], holding: &[bool]) -> Vec<f64> {
	let point_count = injected.len();
	let largest = (1..point_count).fold(0, |best, at| if injected[at] > injected[best] { at } else { best });
	let mut conductors = merge_parallel(wires);
	let first_holding = holding.iter().position(|is_holding| *is_holding);
	let (total_points, first_root) = if first_holding.is_some() { (point_count + 1, point_count) } else { (point_count, largest) };
	if first_holding.is_some() {
		for (at, _) in holding.iter().enumerate().filter(|(_, is_holding)| **is_holding) {
			conductors.push(Conductor { ends: (at, point_count), conductance: HOLDING_CONDUCTANCE, wires: Vec::new() });
		}
	}
	let mut balance: Vec<f64> = (0..total_points).map(|at| if at < point_count && !holding[at] { injected[at] } else { 0.0 }).collect();

	let mut links_at = vec![Vec::new(); total_points];
	for (index, conductor) in conductors.iter().enumerate() {
		links_at[conductor.ends.0].push(index);
		links_at[conductor.ends.1].push(index);
	}
	let forest = spanning_forest(total_points, &conductors, &links_at, first_root);

	let mut flows = vec![0.0; conductors.len()];
	let in_loop: Vec<usize> = (0..conductors.len())
		.filter(|index| {
			let (a, b) = conductors[*index].ends;
			forest.parent[a] != Some(*index) && forest.parent[b] != Some(*index)
		})
		.collect();
	if !in_loop.is_empty() {
		let solved = potentials(&balance, &conductors, &links_at, &forest.is_root);
		for index in &in_loop {
			let conductor = &conductors[*index];
			let (a, b) = conductor.ends;
			flows[*index] = conductor.conductance * (solved[a] - solved[b]);
		}
		for index in &in_loop {
			let (a, b) = conductors[*index].ends;
			balance[a] -= flows[*index];
			balance[b] += flows[*index];
		}
	}
	// What's left runs along the forest, from the leaves in.
	for at in forest.order.iter().rev() {
		let Some(link) = forest.parent[*at] else { continue };
		let conductor = &conductors[link];
		let amps = balance[*at];
		let forwards = *at == conductor.ends.0;
		flows[link] = if forwards { amps } else { -amps };
		balance[conductor.other_end(*at)] += amps;
	}

	let mut currents = vec![0.0; wires.len()];
	for (conductor, flow) in conductors.iter().zip(&flows) {
		let share = flow / conductor.wires.len().max(1) as f64;
		for wire in &conductor.wires {
			currents[*wire] = if wires[*wire].0 == conductor.ends.0 { share } else { -share };
		}
	}
	currents
}
