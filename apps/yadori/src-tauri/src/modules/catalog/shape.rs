//! A part's shape on the canvas: its size and where its ports land. It answers what `src/modules/canvas/geometry.ts` draws, at
//! true size and further out, so an agent can lay out and connect without guessing. `e2e/mcp.e2e.ts` holds the two together.

use serde::Serialize;
use yadori_core::part::{PartDefinition, Port};

/// A dashed box's longest side, which isn't a real size
const UNKNOWN_BOX: f64 = 120.0;
const UNKNOWN_BOX_SHORTEST: f64 = 64.0;
const UNKNOWN_BOX_INSET: f64 = 8.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Top,
    Right,
    Bottom,
    Left,
}

const SIDES: [Side; 4] = [Side::Top, Side::Right, Side::Bottom, Side::Left];

impl Side {
    fn turned(self, quarter_turns: u32) -> Side {
        let index = SIDES.iter().position(|side| *side == self).unwrap_or(0);
        return SIDES[(index + quarter_turns as usize) % 4];
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ShapePort {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub side: Side,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PartShape {
    pub is_true_scale: bool,
    pub width: f64,
    pub height: f64,
    pub ports: Vec<ShapePort>,
}

/// `drawing` is the part's SVG: `art_svg` on a project's part, the art file on a pack's
pub fn part_shape(definition: &PartDefinition, drawing: Option<&str>) -> PartShape {
    let body = definition.body.as_ref();
    let size = body.and_then(|body| Some((body.width.details()?.value.0, body.height.details()?.value.0)));
    if let Some((width, height)) = size {
        let ports = definition.ports.iter().map(|port| shape_port(port, port.x.0, port.y.0, width, height)).collect();
        return PartShape { is_true_scale: true, width, height, ports };
    }
    return match drawing.and_then(view_box_size) {
        Some(size) => dashed_shape_of_drawing(definition, size),
        None => dashed_shape_of_ports(definition),
    };
}

/// A port on a drawing stays on what's drawn, scaled with it
fn dashed_shape_of_drawing(definition: &PartDefinition, (drawing_width, drawing_height): (f64, f64)) -> PartShape {
    let fit = (UNKNOWN_BOX - UNKNOWN_BOX_INSET * 2.0) / drawing_width.max(drawing_height);
    let inner_width = drawing_width * fit;
    let inner_height = drawing_height * fit;
    let width = (inner_width + UNKNOWN_BOX_INSET * 2.0).max(UNKNOWN_BOX_SHORTEST);
    let height = (inner_height + UNKNOWN_BOX_INSET * 2.0).max(UNKNOWN_BOX_SHORTEST);
    let ports = definition
        .ports
        .iter()
        .map(|port| {
            let x = (width - inner_width) / 2.0 + port.x.0.clamp(0.0, drawing_width) * fit;
            let y = (height - inner_height) / 2.0 + port.y.0.clamp(0.0, drawing_height) * fit;
            return shape_port(port, x, y, width, height);
        })
        .collect();
    return PartShape { is_true_scale: false, width, height, ports };
}

/// With no drawing, ports keep only their side and their order, spaced evenly along the box's edge
fn dashed_shape_of_ports(definition: &PartDefinition) -> PartShape {
    let span_x = definition.ports.iter().fold(1.0_f64, |most, port| most.max(port.x.0));
    let span_y = definition.ports.iter().fold(1.0_f64, |most, port| most.max(port.y.0));
    let side_of = |port: &Port| if definition.ports.len() == 1 { Side::Right } else { nearest_side(port.x.0, port.y.0, span_x, span_y) };
    let mut ports = Vec::with_capacity(definition.ports.len());
    for side in SIDES {
        let is_upright = matches!(side, Side::Left | Side::Right);
        let mut on_side: Vec<&Port> = definition.ports.iter().filter(|port| side_of(port) == side).collect();
        on_side.sort_by(|a, b| if is_upright { a.y.0.total_cmp(&b.y.0) } else { a.x.0.total_cmp(&b.x.0) });
        for (index, port) in on_side.iter().enumerate() {
            let along = UNKNOWN_BOX * (index as f64 + 1.0) / (on_side.len() as f64 + 1.0);
            let (x, y) = match side {
                Side::Top => (along, 0.0),
                Side::Right => (UNKNOWN_BOX, along),
                Side::Bottom => (along, UNKNOWN_BOX),
                Side::Left => (0.0, along),
            };
            ports.push(ShapePort { id: port.id.to_string(), x, y, side });
        }
    }
    return PartShape { is_true_scale: false, width: UNKNOWN_BOX, height: UNKNOWN_BOX, ports };
}

fn shape_port(port: &Port, x: f64, y: f64, width: f64, height: f64) -> ShapePort {
    return ShapePort { id: port.id.to_string(), x, y, side: nearest_side(x, y, width, height) };
}

fn nearest_side(x: f64, y: f64, width: f64, height: f64) -> Side {
    let distances = [(Side::Top, y), (Side::Right, width - x), (Side::Bottom, height - y), (Side::Left, x)];
    let mut best = distances[0];
    for distance in distances {
        if distance.1 < best.1 {
            best = distance;
        }
    }
    return best.0;
}

fn view_box_size(svg: &str) -> Option<(f64, f64)> {
    let start = svg.find("viewBox=\"")? + "viewBox=\"".len();
    let end = start + svg[start..].find('"')?;
    let numbers: Vec<f64> = svg[start..end].split(|c: char| c.is_whitespace() || c == ',').filter(|text| !text.is_empty()).map(str::parse).collect::<Result<_, _>>().ok()?;
    let (&width, &height) = (numbers.get(2)?, numbers.get(3)?);
    return (width > 0.0 && height > 0.0).then_some((width, height));
}

impl PartShape {
    /// The size once turned, as `x` and `y` are a placement's top-left at every rotation
    pub fn turned_size(&self, rotation: u32) -> (f64, f64) {
        return if rotation % 2 == 1 { (self.height, self.width) } else { (self.width, self.height) };
    }

    /// A port's place from a placement's top-left, and the way it faces, once turned
    pub fn turned_port(&self, port: &ShapePort, rotation: u32) -> (f64, f64, Side) {
        let (x, y) = match rotation % 4 {
            1 => (self.height - port.y, port.x),
            2 => (self.width - port.x, self.height - port.y),
            3 => (port.y, self.width - port.x),
            _ => (port.x, port.y),
        };
        return (x, y, port.side.turned(rotation));
    }
}

/// To a hundredth of a millimetre, as more only adds noise for whoever reads it
pub fn tidy(value: f64) -> f64 {
    return (value * 100.0).round() / 100.0;
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn part(body: serde_json::Value, ports: serde_json::Value) -> PartDefinition {
        return serde_json::from_value(json!({ "id": "p", "name": "P", "brand": null, "model": null, "category": null, "unit": "piece", "body": body, "art": null, "image": null, "referenceImage": null, "ports": ports, "material": null, "price": null })).unwrap();
    }

    fn millimetres(value: f64) -> serde_json::Value {
        return json!({ "value": value, "unit": "mm", "source": "s" });
    }

    fn sized() -> PartDefinition {
        return part(
            json!({ "width": millimetres(200.0), "height": millimetres(100.0), "depth": null }),
            json!([{ "id": "left", "name": "L", "kind": "k", "x": 0, "y": 50 }, { "id": "bottom", "name": "B", "kind": "k", "x": 150, "y": 100 }]),
        );
    }

    #[test]
    fn a_part_with_a_size_keeps_its_ports_and_faces_the_nearest_edge() {
        let shape = part_shape(&sized(), None);
        assert!(shape.is_true_scale);
        assert_eq!((shape.width, shape.height), (200.0, 100.0));
        assert_eq!(shape.ports[0], ShapePort { id: "left".to_string(), x: 0.0, y: 50.0, side: Side::Left });
        assert_eq!(shape.ports[1].side, Side::Bottom);
    }

    #[test]
    fn a_turn_moves_the_port_and_the_way_it_faces() {
        let shape = part_shape(&sized(), None);
        let bottom = &shape.ports[1];
        assert_eq!(shape.turned_size(1), (100.0, 200.0));
        assert_eq!(shape.turned_port(bottom, 1), (0.0, 150.0, Side::Left));
        assert_eq!(shape.turned_port(bottom, 2), (50.0, 0.0, Side::Top));
        assert_eq!(shape.turned_port(bottom, 3), (100.0, 50.0, Side::Right));
    }

    #[test]
    fn a_dashed_box_takes_its_drawings_proportions_and_its_ports_follow() {
        let definition = part(serde_json::Value::Null, json!([{ "id": "a", "name": "A", "kind": "k", "x": 0, "y": 25 }, { "id": "b", "name": "B", "kind": "k", "x": 200, "y": 25 }]));
        let shape = part_shape(&definition, Some(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 50"></svg>"#));
        assert!(!shape.is_true_scale);
        assert_eq!((shape.width, shape.height), (120.0, 64.0));
        assert_eq!(shape.ports[0], ShapePort { id: "a".to_string(), x: 8.0, y: 32.0, side: Side::Left });
        assert_eq!(shape.ports[1], ShapePort { id: "b".to_string(), x: 112.0, y: 32.0, side: Side::Right });
    }

    #[test]
    fn with_no_drawing_ports_spread_along_their_side() {
        let definition = part(serde_json::Value::Null, json!([{ "id": "a", "name": "A", "kind": "k", "x": 0, "y": 10 }, { "id": "b", "name": "B", "kind": "k", "x": 0, "y": 50 }, { "id": "c", "name": "C", "kind": "k", "x": 100, "y": 50 }, { "id": "d", "name": "D", "kind": "k", "x": 50, "y": 100 }]));
        let shape = part_shape(&definition, None);
        let at = |id: &str| shape.ports.iter().find(|port| port.id == id).unwrap();
        assert_eq!((at("a").x, at("a").y), (0.0, 40.0));
        assert_eq!((at("b").x, at("b").y), (0.0, 80.0));
        assert_eq!((at("c").x, at("c").y), (120.0, 60.0));
        assert_eq!((at("d").x, at("d").y, at("d").side), (60.0, 120.0, Side::Bottom));
    }

    #[test]
    fn one_port_with_no_drawing_goes_on_the_right() {
        let definition = part(serde_json::Value::Null, json!([{ "id": "only", "name": "O", "kind": "k", "x": 0, "y": 0 }]));
        assert_eq!(part_shape(&definition, None).ports[0], ShapePort { id: "only".to_string(), x: 120.0, y: 60.0, side: Side::Right });
    }
}
