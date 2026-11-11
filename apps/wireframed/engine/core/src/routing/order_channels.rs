//! Ordering where wires come in to a node.
//!
//! A wire reaching a node often ends in a jog: along a track, across to the level of its port, and in. Wires coming in
//! to one node the same way should nest, so that the jogs step along in the order of the ports and don't cross.
//!
//! This also holds the kind of route the passes from here on work with: unlike nesting's, it keeps its bends' ids.

use std::rc::Rc;

use crate::jsinterop::{math_max, math_min};
use crate::routing::board_keepins::{WireBoards, WireEnds};
use crate::routing::geometry::{Aabb, Point, port_anchor, round_to_grid};
use crate::routing::js_collections::{JsMap, JsSet, NumberKey, NumberSet, js_sort_by};
use crate::routing::model::{Midpoint, RNode, RWire};
use crate::routing::nest_corridors::{CorridorOptions, WireList, is_movable, sign, stretch_hits_rect, with_midpoints};
use crate::routing::nudge::CorridorObstacles;
use crate::routing::track_penalty::TrackPenalties;

const BOARD_PITCH: f64 = 10.0;
const LANE_PITCH: f64 = 25.0;
/// However far apart the jogs start, the search is abandoned if it has more grid steps than this to try.
const MOST_SEARCH_STEPS: f64 = 240.0;
const COST_TOLERANCE: f64 = 1e-9;
/// How much of the last stretch and the step across a jog has to keep.
const MIN_LANDING: f64 = 20.0;
const MIN_STEP: f64 = 10.0;
/// Where a leg meets a port, it stays longer.
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;
/// Two wires on one track for longer than this cost as much as many crossings.
const MIN_SHARED_ON_TRACK: f64 = 2.0;
const SHARED_TRACK_COST: f64 = 50.0;

/// A point on a wire's route. The ends are the port anchors, and only bends have an id.
#[derive(Clone, Debug, PartialEq)]
pub struct RoutePoint {
	pub x: f64,
	pub y: f64,
	pub id: Option<String>,
	pub is_anchor: bool,
	pub is_port_stub: bool,
}

impl RoutePoint {
	fn anchor(position: Point) -> Self {
		Self { x: position.x, y: position.y, id: None, is_anchor: true, is_port_stub: false }
	}

	/// A corner with no id, nor any marks. Used where passes add one.
	pub fn corner(x: f64, y: f64) -> Self {
		Self { x, y, id: None, is_anchor: false, is_port_stub: false }
	}

	pub fn across(&self, horizontal: bool) -> f64 {
		if horizontal { self.y } else { self.x }
	}

	pub fn along(&self, horizontal: bool) -> f64 {
		if horizontal { self.x } else { self.y }
	}

	pub fn set_across(&mut self, horizontal: bool, value: f64) {
		if horizontal {
			self.y = value;
		} else {
			self.x = value;
		}
	}

	pub fn set_along(&mut self, horizontal: bool, value: f64) {
		if horizontal {
			self.x = value;
		} else {
			self.y = value;
		}
	}

	pub fn position(&self) -> Point {
		Point { x: self.x, y: self.y }
	}
}

pub type Routes = JsMap<String, Vec<RoutePoint>>;

/// Every wire's whole route, for those with both ends on ports that exist.
pub fn routes_of(nodes: &[RNode], wires: &[Rc<RWire>]) -> Routes {
	let mut routes = Routes::default();
	for wire in wires {
		let (Some(source), Some(target)) =
			(port_anchor(nodes, &wire.source_node_id, &wire.source_port_id), port_anchor(nodes, &wire.target_node_id, &wire.target_port_id))
		else {
			continue;
		};
		let midpoints = wire.midpoints.as_deref().unwrap_or_default();
		let mut route = Vec::with_capacity(midpoints.len() + 2);
		route.push(RoutePoint::anchor(source));
		route.extend(midpoints.iter().map(|midpoint| RoutePoint {
			x: midpoint.x,
			y: midpoint.y,
			id: midpoint.id.clone(),
			is_anchor: false,
			is_port_stub: midpoint.is_port_stub == Some(true),
		}));
		route.push(RoutePoint::anchor(target));
		routes.insert(wire.id.clone(), route);
	}
	routes
}

/// Routes as the track penalties take them.
pub fn route_positions(routes: &Routes) -> impl Iterator<Item = (&str, Vec<Point>)> {
	routes.iter().map(|(id, route)| (id.as_str(), route.iter().map(RoutePoint::position).collect()))
}

pub fn track_penalties(nodes: &[RNode], wires: &[Rc<RWire>], routes: &Routes, options: &CorridorOptions) -> TrackPenalties {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	TrackPenalties::build(nodes, &wire_refs, route_positions(routes), options.lane_half_widths.as_ref())
}

/// A new list with these wires' routes, or the same list if there are none. Unlike [`apply_moved_routes`], followers
/// aren't touched.
///
/// [`apply_moved_routes`]: crate::routing::nest_corridors::apply_moved_routes
pub fn with_moved_routes(wires: &WireList, routes: &Routes, moved: &JsSet<String>) -> WireList {
	if moved.is_empty() {
		return wires.clone();
	}
	Rc::new(
		wires
			.iter()
			.map(|wire| match routes.get(&wire.id) {
				Some(route) if moved.contains(&wire.id) => {
					let inner = if route.len() >= 2 { &route[1..route.len() - 1] } else { &[] };
					let midpoints = inner
						.iter()
						.map(|point| Midpoint { id: point.id.clone(), x: point.x, y: point.y, is_port_stub: point.is_port_stub.then_some(true) })
						.collect();
					with_midpoints(wire, midpoints)
				}
				_ => wire.clone(),
			})
			.collect(),
	)
}

/// A straight stretch, for testing against other stretches and obstacles.
#[derive(Clone, Copy, Debug)]
pub struct Stretch {
	pub at: f64,
	pub low: f64,
	pub high: f64,
	pub horizontal: bool,
}

/// The end of a route coming in to a node: along a track, a step across, and in to the port.
#[derive(Clone, Debug)]
struct Landing {
	track: f64,
	/// Where the step across is, along the track.
	jog: f64,
	track_start: f64,
	/// The level of the port, across the track.
	level: f64,
	end: f64,
	/// Where the leg before the track comes from, across it.
	before: f64,
	min_leg: f64,
	/// Which way the wire goes along the track and across it: 1 or -1.
	direction: f64,
	step_direction: f64,
	index: usize,
	wire_id: String,
	horizontal: bool,
}

impl Landing {
	fn of(wire: &RWire, route: &[RoutePoint]) -> Option<Self> {
		if route.len() < 5 {
			return None;
		}
		let [leg, start, jog, level, end] = &route[route.len() - 5..] else {
			return None;
		};
		let (x_gap, y_gap) = ((start.x - jog.x).abs(), (start.y - jog.y).abs());
		let horizontal = if y_gap < 1.0 && x_gap >= 1.0 {
			true
		} else if y_gap >= 1.0 && x_gap < 1.0 {
			false
		} else {
			return None;
		};
		let (along, across) = (|point: &RoutePoint| point.along(horizontal), |point: &RoutePoint| point.across(horizontal));
		if (along(jog) - along(level)).abs() >= 1.0
			|| (across(jog) - across(level)).abs() < 1.0
			|| (across(level) - across(end)).abs() >= 1.0
			|| (along(level) - along(end)).abs() < 1.0
			|| (along(leg) - along(start)).abs() >= 1.0
			|| (across(leg) - across(start)).abs() < 1.0
		{
			return None;
		}
		let step_direction = sign(across(level) - across(start));
		if step_direction != sign(across(start) - across(leg)) {
			return None;
		}
		Some(Self {
			track: across(start),
			jog: along(jog),
			track_start: along(start),
			level: across(level),
			end: along(end),
			before: across(leg),
			min_leg: if leg.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG },
			direction: sign(along(end) - along(level)),
			step_direction,
			index: route.len() - 4,
			wire_id: wire.id.clone(),
			horizontal,
		})
	}

	/// The route's last stretches, in the order they're costed, with the track and jog here.
	fn stretches(&self, track: f64, jog: f64) -> [Stretch; 4] {
		let horizontal = self.horizontal;
		[
			Stretch { at: track, low: math_min(self.track_start, jog), high: math_max(self.track_start, jog), horizontal },
			Stretch { at: jog, low: math_min(track, self.level), high: math_max(track, self.level), horizontal: !horizontal },
			Stretch { at: self.track_start, low: math_min(self.before, track), high: math_max(self.before, track), horizontal: !horizontal },
			Stretch { at: self.level, low: math_min(jog, self.end), high: math_max(jog, self.end), horizontal },
		]
	}
}

fn share_enough(a: &Landing, b: &Landing, grid: f64) -> bool {
	let top = math_min(math_max(a.jog, a.track_start), math_max(b.jog, b.track_start));
	let bottom = math_max(math_min(a.jog, a.track_start), math_min(b.jog, b.track_start));
	top - bottom > grid
}

/// What landings on these tracks and jogs cost: the penalties of each stretch, and how they get in each other's way.
fn landings_cost(placed: &[(&Landing, [Stretch; 4])], penalties: &TrackPenalties, exempt: &JsSet<String>) -> f64 {
	let mut cost = 0.0;
	for (first, (landing, stretches)) in placed.iter().enumerate() {
		for stretch in stretches {
			cost += penalties.penalty(&landing.wire_id, stretch.horizontal, stretch.low, stretch.high, stretch.at, Some(exempt));
		}
		for (_, others) in &placed[first + 1..] {
			for a in stretches {
				for b in others {
					cost += conflict(a, b);
				}
			}
		}
	}
	cost
}

fn conflict(a: &Stretch, b: &Stretch) -> f64 {
	if a.horizontal == b.horizontal {
		if (a.at - b.at).abs() > 1.0 {
			return 0.0;
		}
		return if math_min(a.high, b.high) - math_max(a.low, b.low) > MIN_SHARED_ON_TRACK { SHARED_TRACK_COST } else { 0.0 };
	}
	let (across, upright) = if a.horizontal { (a, b) } else { (b, a) };
	if across.low < upright.at && upright.at < across.high && upright.low < across.at && across.at < upright.high { 1.0 } else { 0.0 }
}

/// Where the jogs go, walking along the track from the furthest they can be pushed towards the track's start.
/// `None` if nowhere fits. The result is the first jog's position, as a coordinate.
fn best_first_jog(order: &[&Landing], penalties: &TrackPenalties, exempt: &JsSet<String>, pitch: f64, grid: f64) -> Option<f64> {
	let direction = order[0].direction;
	let mut from = f64::NEG_INFINITY;
	for (position, landing) in order.iter().enumerate() {
		from = math_max(from, direction * landing.track_start + MIN_LEG + pitch * position as f64);
	}
	let to = order[0].end * direction - MIN_LANDING;
	if !(from <= to) || (to - from) / grid > MOST_SEARCH_STEPS {
		return None;
	}

	let jog_at = |first: f64, position: usize| round_to_grid(first - direction * pitch * position as f64, grid);
	let mut best = None;
	let (mut best_cost, mut best_moved) = (f64::INFINITY, f64::INFINITY);
	let mut scaled = from;
	while scaled <= to {
		let first = scaled * direction;
		let mut cost = 0.0;
		let mut moved = 0.0;
		for (position, landing) in order.iter().enumerate() {
			let jog = jog_at(scaled * direction, position);
			let stretches = landing.stretches(landing.track, jog);
			let (step, last) = (&stretches[1], &stretches[3]);
			cost = cost
				+ penalties.penalty(&landing.wire_id, step.horizontal, step.low, step.high, step.at, Some(exempt))
				+ penalties.penalty(&landing.wire_id, last.horizontal, last.low, last.high, last.at, Some(exempt));
			moved += (jog - landing.jog).abs();
		}
		if (moved < best_moved && (cost - best_cost).abs() <= COST_TOLERANCE) || cost < best_cost - COST_TOLERANCE {
			best = Some(first);
			best_cost = cost;
			best_moved = moved;
		}
		scaled += grid;
	}
	best
}

/// A group of landings on one node, the same way.
struct Group<'a> {
	landings: &'a [Landing],
	order: Vec<&'a Landing>,
	exempt: JsSet<String>,
	pitch: f64,
	grid: f64,
}

impl Group<'_> {
	/// New tracks and jogs for a group, or `None` if it stays as it is.
	fn rearranged(&self, penalties: &TrackPenalties, obstacles: &CorridorObstacles) -> Option<(JsMap<String, f64>, JsMap<String, f64>)> {
		let (pitch, grid) = (self.pitch, self.grid);
		let order = &self.order;
		let (direction, step_direction) = (order[0].direction, order[0].step_direction);

		let jogs_spaced = order.windows(2).all(|pair| direction * (pair[0].jog - pair[1].jog) >= pitch - 0.5);
		let tracks_stepped = order.windows(2).all(|pair| step_direction * pair[1].track > step_direction * pair[0].track + 0.5);
		if jogs_spaced && tracks_stepped {
			return None;
		}

		let mut jogs: JsMap<String, f64> = JsMap::default();
		if jogs_spaced {
			for landing in order {
				jogs.insert(landing.wire_id.clone(), landing.jog);
			}
		} else {
			let first = best_first_jog(order, penalties, &self.exempt, pitch, grid)?;
			for (position, landing) in order.iter().enumerate() {
				jogs.insert(landing.wire_id.clone(), round_to_grid(first - direction * pitch * position as f64, grid));
			}
		}

		let (mut lowest, mut highest) = (f64::NEG_INFINITY, f64::INFINITY);
		for (position, landing) in order.iter().enumerate() {
			let offset = pitch * position as f64;
			lowest = math_max(lowest, landing.before * step_direction + landing.min_leg - offset);
			highest = math_min(highest, step_direction * landing.level + -MIN_STEP - offset);
		}
		if !(highest >= lowest) || (highest - lowest) / grid > MOST_SEARCH_STEPS {
			return None;
		}

		// What's in each wire's way, and which of that it's in already and so can stay in.
		let mut obstacles_of: JsMap<&str, Vec<Aabb>> = JsMap::default();
		let mut already_hit: JsMap<&str, JsSet<usize>> = JsMap::default();
		for landing in self.landings {
			let rects: Vec<Aabb> = obstacles.around(&landing.wire_id).copied().collect();
			let mut hit = JsSet::default();
			for stretch in landing.stretches(landing.track, landing.jog) {
				for (index, rect) in rects.iter().enumerate() {
					if stretch_hits_rect(stretch.horizontal, stretch.at, stretch.low, stretch.high, rect) {
						hit.insert(index);
					}
				}
			}
			already_hit.insert(&landing.wire_id, hit);
			obstacles_of.insert(&landing.wire_id, rects);
		}

		let now: Vec<(&Landing, [Stretch; 4])> = self.landings.iter().map(|landing| (landing, landing.stretches(landing.track, landing.jog))).collect();
		let mut best_cost = landings_cost(&now, penalties, &self.exempt);
		let mut best_moved = f64::INFINITY;
		let mut best_tracks: Option<JsMap<String, f64>> = None;

		let mut base = lowest;
		loop {
			let mut tracks: JsMap<String, f64> = JsMap::default();
			for (position, landing) in order.iter().enumerate() {
				// Unlike the bound it comes from, the base isn't turned back by the direction, so a group stepping the
				// negative way gets tracks that all fail below.
				tracks.insert(landing.wire_id.clone(), round_to_grid(base + step_direction * pitch * position as f64, grid));
			}
			let track_of = |landing: &Landing| tracks.get(&landing.wire_id).copied().unwrap_or(f64::NAN);
			let jog_of = |landing: &Landing| jogs.get(&landing.wire_id).copied().unwrap_or(f64::NAN);

			let fits = order.iter().all(|landing| {
				let (track, jog) = (track_of(landing), jog_of(landing));
				if landing.min_leg > step_direction * (track - landing.before)
					|| step_direction * (landing.level - track) < MIN_STEP
					|| (jog - landing.track_start).abs() < MIN_STEP
					|| sign(jog - landing.track_start) != sign(landing.jog - landing.track_start)
					|| direction * (landing.end - jog) < MIN_LANDING
				{
					return false;
				}
				let rects = obstacles_of.get(landing.wire_id.as_str()).map_or(&[][..], Vec::as_slice);
				let hit = already_hit.get(landing.wire_id.as_str());
				landing.stretches(track, jog).iter().all(|stretch| {
					rects.iter().enumerate().all(|(index, rect)| {
						!stretch_hits_rect(stretch.horizontal, stretch.at, stretch.low, stretch.high, rect) || hit.is_some_and(|hit| hit.contains(&index))
					})
				})
			});
			if fits {
				let placed: Vec<(&Landing, [Stretch; 4])> = order.iter().map(|&landing| (landing, landing.stretches(track_of(landing), jog_of(landing)))).collect();
				let cost = landings_cost(&placed, penalties, &self.exempt);
				let moved = order.iter().fold(0.0, |total, landing| total + (track_of(landing) - landing.track).abs() + (jog_of(landing) - landing.jog).abs());
				if cost < best_cost - COST_TOLERANCE || (moved < best_moved && (cost - best_cost).abs() <= COST_TOLERANCE && best_tracks.is_some()) {
					best_tracks = Some(tracks);
					best_cost = cost;
					best_moved = moved;
				}
			}
			base += grid;
			if !(highest >= base) {
				break;
			}
		}
		best_tracks.map(|tracks| (tracks, jogs))
	}
}

/// Puts the jogs of wires landing on one node in order.
pub fn order_channels(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let grid = options.grid;
	let mut routes = routes_of(nodes, wires);
	let penalties = track_penalties(nodes, wires, &routes, options);
	let obstacles = CorridorObstacles::build(nodes, wires);
	let boards = WireBoards::build(nodes, wires.iter().map(|wire| WireEnds { id: &wire.id, source_node: &wire.source_node_id, target_node: &wire.target_node_id }));
	let any_wire_on_board = wires.iter().any(|wire| boards.boards_for_wire(&wire.id).is_some());

	let mut groups: JsMap<String, Vec<Landing>> = JsMap::default();
	let mut on_board: JsMap<String, bool> = JsMap::default();
	for wire in wires.iter() {
		if !is_movable(wire, options) {
			continue;
		}
		let Some(landing) = routes.get(&wire.id).and_then(|route| Landing::of(wire, route)) else {
			continue;
		};
		let key = format!("{}|{}|{}|{}", wire.target_node_id, landing.horizontal, landing.direction, landing.step_direction);
		if any_wire_on_board {
			on_board.insert(key.clone(), boards.keepins.board_of(&wire.target_node_id).is_some());
		}
		groups.entry(key).or_default().push(landing);
	}

	let mut moved: JsSet<String> = JsSet::default();
	for (key, landings) in &groups {
		if landings.len() < 2 {
			continue;
		}
		let pitch = if on_board.get(key).copied().unwrap_or(false) { BOARD_PITCH } else { LANE_PITCH };
		if let Some(scope) = &options.scope_wire_ids
			&& !landings.iter().any(|landing| scope.contains(&landing.wire_id))
		{
			continue;
		}
		let levels: NumberSet = landings.iter().map(|landing| NumberKey::from(landing.level)).collect();
		if levels.len() != landings.len() {
			continue;
		}
		let all_share = landings.iter().enumerate().all(|(first, a)| landings.iter().enumerate().all(|(second, b)| first == second || share_enough(a, b, grid)));
		if !all_share {
			continue;
		}
		let step_direction = landings[0].step_direction;
		let mut order: Vec<&Landing> = landings.iter().collect();
		js_sort_by(&mut order, |right, left| step_direction * (right.level - left.level) < 0.0);
		let exempt: JsSet<String> = landings.iter().map(|landing| landing.wire_id.clone()).collect();
		let group = Group { landings, order, exempt, pitch, grid };

		let Some((tracks, jogs)) = group.rearranged(&penalties, &obstacles) else {
			continue;
		};
		for landing in landings {
			let Some(route) = routes.get_mut(&landing.wire_id) else {
				continue;
			};
			let track = tracks.get(&landing.wire_id).copied().unwrap_or(f64::NAN);
			let jog = jogs.get(&landing.wire_id).copied().unwrap_or(f64::NAN);
			let (index, horizontal) = (landing.index, landing.horizontal);
			route[index].set_across(horizontal, track);
			route[index + 1].set_across(horizontal, track);
			route[index + 1].set_along(horizontal, jog);
			route[index + 2].set_along(horizontal, jog);
			moved.insert(landing.wire_id.clone());
		}
	}
	with_moved_routes(wires, &routes, &moved)
}
