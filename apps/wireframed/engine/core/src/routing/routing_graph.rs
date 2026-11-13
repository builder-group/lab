//! What the router knows about a diagram before it looks at any wire: the obstacles, the tracks a wire may run along,
//! the zones and the boards.

use crate::jsinterop::{math_max, math_min};
use crate::routing::board_keepins::BoardKeepins;
use crate::routing::geometry::{Aabb, Side, is_routing_obstacle, node_aabb, port_canvas_position, port_exit_side_on, round_to_grid};
use crate::routing::js_collections::{JsMap, NumberSet, js_sort_by, sort_numbers};
use crate::routing::model::RNode;
use crate::routing::zone_keepouts::{ZoneKeepouts, ZoneOwnership};

/// One bucket covers this many canvas units along the axis.
const BUCKET_SIZE: f64 = 128.0;

/// Two tracks at least this far apart get another track on the grid point nearest their middle.
const MIDLINE_MIN_GAP: f64 = 30.0;

/// A port also makes a track this far out from it, where the wire can first turn.
const PORT_STUB_LENGTH: f64 = 40.0;

/// Tracks go this far outside everything, so a wire can always go around the whole diagram.
const OUTER_MARGIN: f64 = 60.0;

/// Which of a box's coordinates a `BucketIndex` looks at.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Axis {
	X,
	Y,
}

impl Axis {
	/// A box's start and extent along this axis.
	fn span_of(self, rect: &Aabb) -> (f64, f64) {
		match self {
			Axis::X => (rect.x, rect.width),
			Axis::Y => (rect.y, rect.height),
		}
	}
}

/// The boxes that reach each 128-unit stretch of one axis, so a track only has to test the boxes near it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BucketIndex {
	first_bucket: f64,
	buckets: Vec<Vec<usize>>,
}

impl BucketIndex {
	/// Indexes `rects` by position in the slice. A box's first and last bucket are both inclusive.
	///
	/// A NaN coordinate on a box leaves that box out, and it doesn't affect the extent either. Any infinite extent
	/// gives an empty index, so nothing is found at any coordinate.
	pub fn build(rects: &[Aabb], axis: Axis) -> Self {
		let mut low = f64::INFINITY;
		let mut high = f64::NEG_INFINITY;
		for rect in rects {
			let (start, extent) = axis.span_of(rect);
			let end = start + extent;
			high = if high < end { end } else { high };
			low = if low > start { start } else { low };
		}
		if !(low.is_finite() && high.is_finite()) {
			return Self::default();
		}

		let first_bucket = bucket_of(low);
		let mut buckets = Vec::new();
		let last_bucket = bucket_of(high) - first_bucket;
		let mut bucket = 0.0;
		while bucket <= last_bucket {
			buckets.push(Vec::new());
			bucket += 1.0;
		}

		for (index, rect) in rects.iter().enumerate() {
			let (start, extent) = axis.span_of(rect);
			let last = bucket_of(start + extent) - first_bucket;
			let mut bucket = bucket_of(start) - first_bucket;
			while bucket <= last {
				buckets[bucket as usize].push(index);
				bucket += 1.0;
			}
		}
		Self { first_bucket, buckets }
	}

	/// The boxes in the bucket holding `coordinate`, lowest index first. They only might reach it, since a bucket is
	/// coarse. NaN and anything outside the index finds nothing.
	pub fn near(&self, coordinate: f64) -> &[usize] {
		let bucket = bucket_of(coordinate) - self.first_bucket;
		if bucket >= 0.0 && bucket < self.buckets.len() as f64 {
			&self.buckets[bucket as usize]
		} else {
			&[]
		}
	}
}

fn bucket_of(coordinate: f64) -> f64 {
	(coordinate / BUCKET_SIZE).floor()
}

/// A port the router knows about. `obstacle` is an index into [`RoutingGraph::obstacles`].
#[derive(Clone, Debug, PartialEq)]
pub struct PortAnchor {
	pub x: f64,
	pub y: f64,
	pub obstacle: usize,
	pub node_id: String,
}

/// Everything about a diagram that doesn't depend on which wire is being routed.
#[derive(Clone, Debug)]
pub struct RoutingGraph {
	pub grid: f64,
	/// The vertical tracks a wire can run along: their x, ascending.
	pub xs: Vec<f64>,
	/// The horizontal tracks: their y, ascending.
	pub ys: Vec<f64>,
	/// Each routing obstacle's box. A node whose x or width isn't finite isn't here.
	pub obstacles: Vec<Aabb>,
	/// The same boxes grown by the clearance.
	pub padded_obstacles: Vec<Aabb>,
	pub obstacle_ids: Vec<String>,
	/// `padded_obstacles` by x and by y.
	pub padded_along_x: BucketIndex,
	pub padded_along_y: BucketIndex,
	pub ports_by_x: Vec<PortAnchor>,
	pub ports_by_y: Vec<PortAnchor>,
	pub zones: ZoneKeepouts,
	pub zone_ownership: ZoneOwnership,
	pub boards: BoardKeepins,
	/// For each board, its own obstacle.
	pub obstacle_of_board: Vec<Option<usize>>,
	/// For each obstacle, the board it is or is attached to. Empty, not all `None`, when there are no boards.
	pub board_of_obstacle: Vec<Option<usize>>,
}

impl RoutingGraph {
	/// Nothing, if no node is an obstacle with a finite x and width. `nodes` holds everything, including what isn't
	/// an obstacle: zones and boards look there for themselves.
	pub fn build(nodes: &[RNode], grid: f64, clearance: f64) -> Option<Self> {
		let candidates: Vec<&RNode> = nodes.iter().filter(|node| is_routing_obstacle(node)).collect();

		let mut first_with_id: JsMap<&str, &RNode> = JsMap::default();
		for &node in &candidates {
			first_with_id.entry(node.id.as_str()).or_insert(node);
		}

		let mut tracks = TrackSets { xs: NumberSet::default(), ys: NumberSet::default(), grid };
		let mut obstacles = Vec::new();
		let mut padded_obstacles = Vec::new();
		let mut obstacle_ids: Vec<String> = Vec::new();
		let mut first_index_of_id: JsMap<&str, usize> = JsMap::default();
		let mut ports_by_y = Vec::new();
		for &node in &candidates {
			let tight = node_aabb(node, 0.0);
			let padded = node_aabb(node, clearance);
			if !tight.x.is_finite() || !tight.width.is_finite() {
				continue;
			}
			let obstacle = *first_index_of_id.entry(node.id.as_str()).or_insert(obstacle_ids.len());
			obstacles.push(tight);
			padded_obstacles.push(padded);
			obstacle_ids.push(node.id.clone());
			for edge in [tight.x, tight.x + tight.width, padded.x, padded.x + padded.width] {
				tracks.add_x(edge);
			}
			for edge in [tight.y, tight.y + tight.height, padded.y, padded.y + padded.height] {
				tracks.add_y(edge);
			}

			// A repeated id means every copy's ports are read off the first node with it.
			let owner = first_with_id[node.id.as_str()];
			for port in node.ports.iter().filter_map(|port| owner.port(&port.id)) {
				let position = port_canvas_position(owner, port);
				ports_by_y.push(PortAnchor { x: position.x, y: position.y, obstacle, node_id: node.id.clone() });
				tracks.add_x(position.x);
				tracks.add_y(position.y);
				match port_exit_side_on(owner, port) {
					Side::Left => tracks.add_x(position.x - PORT_STUB_LENGTH),
					Side::Right => tracks.add_x(position.x + PORT_STUB_LENGTH),
					Side::Top => tracks.add_y(position.y - PORT_STUB_LENGTH),
					Side::Bottom => tracks.add_y(position.y + PORT_STUB_LENGTH),
				}
			}
		}
		if obstacles.is_empty() {
			return None;
		}

		let zones = ZoneKeepouts::build(nodes);
		for zone in &zones.narrow {
			tracks.add_x(zone.x);
			tracks.add_x(zone.x + zone.width);
			tracks.add_y(zone.y);
			tracks.add_y(zone.y + zone.height);
		}
		tracks.add_outer_tracks(padded_obstacles.iter().chain(&zones.narrow));

		let boards = BoardKeepins::build(nodes);
		let obstacle_of_board = boards.boards.iter().map(|board| first_index_of_id.get(board.id.as_str()).copied()).collect();
		let board_of_obstacle = if boards.boards.is_empty() {
			Vec::new()
		} else {
			obstacle_ids.iter().map(|id| boards.board_of(id)).collect()
		};

		let mut ports_by_x = ports_by_y.clone();
		js_sort_by(&mut ports_by_x, |right, left| right.x < left.x);
		js_sort_by(&mut ports_by_y, |right, left| right.y < left.y);

		Some(Self {
			grid,
			xs: tracks_with_midlines(&tracks.xs, grid),
			ys: tracks_with_midlines(&tracks.ys, grid),
			padded_along_x: BucketIndex::build(&padded_obstacles, Axis::X),
			padded_along_y: BucketIndex::build(&padded_obstacles, Axis::Y),
			obstacles,
			padded_obstacles,
			obstacle_ids,
			ports_by_x,
			ports_by_y,
			zone_ownership: ZoneOwnership::build(&zones),
			zones,
			boards,
			obstacle_of_board,
			board_of_obstacle,
		})
	}
}

/// The tracks while they're being collected. Their order counts: a NaN among them stays where the sort finds it.
struct TrackSets {
	xs: NumberSet,
	ys: NumberSet,
	grid: f64,
}

impl TrackSets {
	fn add_x(&mut self, x: f64) {
		self.xs.insert(round_to_grid(x, self.grid).into());
	}

	fn add_y(&mut self, y: f64) {
		self.ys.insert(round_to_grid(y, self.grid).into());
	}

	fn add_outer_tracks<'a>(&mut self, boxes: impl Iterator<Item = &'a Aabb> + Clone) {
		let fold = |start: f64, pick: fn(f64, f64) -> f64, of: fn(&Aabb) -> f64| boxes.clone().map(of).fold(start, pick);
		let left = fold(f64::INFINITY, math_min, |rect| rect.x);
		let right = fold(f64::NEG_INFINITY, math_max, |rect| rect.x + rect.width);
		let top = fold(f64::INFINITY, math_min, |rect| rect.y);
		let bottom = fold(f64::NEG_INFINITY, math_max, |rect| rect.y + rect.height);
		self.add_x(left - OUTER_MARGIN);
		self.add_x(right + OUTER_MARGIN);
		self.add_y(top - OUTER_MARGIN);
		self.add_y(bottom + OUTER_MARGIN);
	}
}

/// The tracks in ascending order, with a grid-snapped midline added to each gap of at least 30.
///
/// Midlines are not subdivided further, and one that lands on an existing track collapses into it, as the result
/// goes through a set. `-0` comes out as `0`, as it does from any JS `Set`.
pub fn tracks_with_midlines(tracks: &NumberSet, grid: f64) -> Vec<f64> {
	let mut sorted: Vec<f64> = tracks.iter().map(|track| track.value()).collect();
	sort_numbers(&mut sorted);

	let mut with_midlines = NumberSet::default();
	for (index, &track) in sorted.iter().enumerate() {
		with_midlines.insert(track.into());
		if let Some(&next) = sorted.get(index + 1) {
			if next - track >= MIDLINE_MIN_GAP {
				with_midlines.insert(round_to_grid((next + track) * 0.5, grid).into());
			}
		}
	}

	let mut result: Vec<f64> = with_midlines.iter().map(|track| track.value()).collect();
	sort_numbers(&mut result);
	result
}

#[cfg(test)]
mod tests {
	use super::*;

	fn rect(x: f64, width: f64) -> Aabb {
		Aabb { x, y: 0.0, width, height: 0.0 }
	}

	#[test]
	fn buckets_are_inclusive_and_relative_to_the_lowest_box() {
		let index = BucketIndex::build(&[rect(130.0, 10.0), rect(100.0, 200.0)], Axis::X);
		assert_eq!(index.first_bucket, 0.0);
		assert_eq!(index.near(127.0), &[1]);
		assert_eq!(index.near(128.0), &[0, 1]);
		assert_eq!(index.near(290.0), &[1]);
		assert!(index.near(-1.0).is_empty());
		assert!(index.near(400.0).is_empty());
		assert!(index.near(f64::NAN).is_empty());
	}

	#[test]
	fn an_infinite_extent_empties_the_index() {
		let index = BucketIndex::build(&[rect(0.0, 10.0), rect(f64::INFINITY, 0.0)], Axis::X);
		assert!(index.near(5.0).is_empty());
	}

	#[test]
	fn midlines_only_fill_gaps_of_thirty() {
		let tracks: NumberSet = [100.0, 0.0, 29.0].into_iter().map(Into::into).collect();
		assert_eq!(tracks_with_midlines(&tracks, 10.0), vec![0.0, 29.0, 60.0, 100.0]);
	}
}
