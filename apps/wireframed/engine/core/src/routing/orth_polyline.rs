//! Cleaning a route up into horizontal and vertical segments.

use crate::routing::geometry::Point;

/// Coordinates closer than this count as lined up, in every step here.
const ALIGNMENT_TOLERANCE: f64 = 2.0;

/// A polyline vertex with a label that survives normalization. Corners added along the way have none.
#[derive(Clone, Debug, PartialEq)]
pub struct TaggedPoint {
	pub x: f64,
	pub y: f64,
	pub tag: Option<String>,
}

impl TaggedPoint {
	fn untagged(x: f64, y: f64) -> Self {
		TaggedPoint { x, y, tag: None }
	}
}

/// Removes vertices lined up on one axis with both neighbours. Each is compared against the last vertex kept, not
/// its neighbour in the input, so a slow drift stops being dropped once it has moved past the tolerance.
fn drop_collinear_points(points: &[TaggedPoint]) -> Vec<TaggedPoint> {
	if points.len() < 3 {
		return points.to_vec();
	}
	let lined_up = |a: f64, b: f64| (a - b).abs() < ALIGNMENT_TOLERANCE;
	let mut kept = vec![points[0].clone()];
	for pair in points[1..].windows(2) {
		let (point, next) = (&pair[0], &pair[1]);
		let previous = &kept[kept.len() - 1];
		let on_vertical = lined_up(previous.x, point.x) && lined_up(point.x, next.x);
		let on_horizontal = lined_up(previous.y, point.y) && lined_up(point.y, next.y);
		if !on_vertical && !on_horizontal {
			kept.push(point.clone());
		}
	}
	kept.push(points[points.len() - 1].clone());
	kept
}

/// Makes a route orthogonal: drops collinear vertices, adds a corner wherever a segment moves on both axes by more
/// than the tolerance, then squares up the remaining vertices along each segment's dominant axis.
///
/// The first point stays put. The last stays put too, but the vertex before it moves to line up with it after the
/// sweep has already used that vertex's old position, so the result is not guaranteed orthogonal: two same-way
/// segments in a row can leave the earlier one slanted.
pub fn normalize_orth_polyline_tagged(points: &[TaggedPoint]) -> Vec<TaggedPoint> {
	if points.len() < 2 {
		return points.to_vec();
	}
	let cleaned = drop_collinear_points(points);
	let mut with_corners = vec![cleaned[0].clone()];
	for point in &cleaned[1..] {
		let previous = &with_corners[with_corners.len() - 1];
		if (previous.x - point.x).abs() > ALIGNMENT_TOLERANCE && (previous.y - point.y).abs() > ALIGNMENT_TOLERANCE {
			let corner = TaggedPoint::untagged(point.x, previous.y);
			with_corners.push(corner);
		}
		with_corners.push(point.clone());
	}
	let mut route = drop_collinear_points(&with_corners);
	if route.len() < 3 {
		return route;
	}

	let runs_horizontally: Vec<bool> = route.windows(2).map(|segment| (segment[1].x - segment[0].x).abs() >= (segment[1].y - segment[0].y).abs()).collect();
	let last = route.len() - 1;
	for index in 1..last {
		if runs_horizontally[index - 1] {
			route[index].y = route[index - 1].y;
		} else {
			route[index].x = route[index - 1].x;
		}
	}
	if runs_horizontally[last - 1] {
		route[last - 1].y = route[last].y;
	} else {
		route[last - 1].x = route[last].x;
	}
	route
}

/// `normalize_orth_polyline_tagged` for a route with no labels.
pub fn normalize_orth_polyline(points: &[Point]) -> Vec<Point> {
	let tagged: Vec<TaggedPoint> = points.iter().map(|point| TaggedPoint::untagged(point.x, point.y)).collect();
	normalize_orth_polyline_tagged(&tagged).iter().map(|point| Point { x: point.x, y: point.y }).collect()
}
