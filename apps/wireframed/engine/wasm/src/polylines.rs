//! Polyline exports. JS passes polylines flat, as `[x0, y0, x1, y1, ...]`, and a trailing partial point is ignored.

use wasm_bindgen::prelude::*;
use wireframed_core::routing::geometry::{self, Point};
use wireframed_core::routing::orth_polyline::{self, TaggedPoint};

fn points_from_flat(flat: &[f64]) -> Vec<Point> {
	flat.chunks_exact(2).map(|point| Point { x: point[0], y: point[1] }).collect()
}

fn points_to_flat(points: &[Point]) -> Vec<f64> {
	points.iter().flat_map(|point| [point.x, point.y]).collect()
}

/// The value given in JS for a vertex with no tag.
const UNTAGGED: f64 = -1.0;

#[wasm_bindgen]
pub fn point_seg_dist(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
	geometry::point_seg_dist(px, py, ax, ay, bx, by)
}

#[wasm_bindgen]
pub fn polyline_length(points: Vec<f64>) -> f64 {
	geometry::polyline_length(&points_from_flat(&points))
}

#[wasm_bindgen]
pub fn sub_polyline(points: Vec<f64>, from: f64, to: f64) -> Vec<f64> {
	points_to_flat(&geometry::sub_polyline(&points_from_flat(&points), from, to))
}

#[wasm_bindgen]
pub fn arc_at_closest_point(points: Vec<f64>, x: f64, y: f64) -> f64 {
	geometry::arc_at_closest_point(&points_from_flat(&points), x, y)
}

#[wasm_bindgen]
pub fn is_on_bundle_span(points: Vec<f64>, x: f64, y: f64, tolerance: f64) -> bool {
	geometry::is_on_bundle_span(&points_from_flat(&points), x, y, tolerance)
}

#[wasm_bindgen]
pub fn compute_member_offsets(widths: Vec<f64>, gap: f64) -> Vec<f64> {
	geometry::compute_member_offsets(&widths, gap)
}

#[wasm_bindgen]
pub fn normalize_orth_polyline(points: Vec<f64>) -> Vec<f64> {
	points_to_flat(&orth_polyline::normalize_orth_polyline(&points_from_flat(&points)))
}

/// Takes and gives `[x, y, tag]` triples. Tags are strings inside, so they go through text: a NaN loses its sign and
/// payload here, and a real tag of -1 can't be told from `UNTAGGED`.
#[wasm_bindgen]
pub fn normalize_orth_polyline_tagged(points: Vec<f64>) -> Vec<f64> {
	let tagged: Vec<TaggedPoint> = points.chunks_exact(3).map(|point| TaggedPoint { x: point[0], y: point[1], tag: Some(point[2].to_string()) }).collect();
	orth_polyline::normalize_orth_polyline_tagged(&tagged)
		.iter()
		.flat_map(|point| {
			let tag = point.tag.as_deref().map_or(UNTAGGED, |tag| tag.parse().unwrap_or(UNTAGGED));
			[point.x, point.y, tag]
		})
		.collect()
}
