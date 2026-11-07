//! Part definitions: a record with optional sections, so a part has features by composition

use crate::fact::{Fact, Facts};
use crate::ids::{CurrencyCode, PartId, PortId, PortKindId, SourceId};
use crate::units::{Metres, Millimetres};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PartDefinition {
    pub id: PartId,
    pub name: String,
    pub brand: Option<String>,
    pub model: Option<String>,
    pub category: Option<String>,
    #[serde(default)]
    pub links: Vec<Link>,
    pub unit: StockUnit,
    pub body: Option<Body>,
    /// Path to an SVG in the pack. Its view box is in millimetres and matches the body when the size is known.
    pub art: Option<String>,
    /// The drawing's SVG text, embedded when the part is pinned to a project, so the project opens without its pack.
    /// Null in a pack, where `art` points at the file.
    #[serde(default)]
    pub art_svg: Option<String>,
    /// A photo of the product. A data URI for a person's own image in a project, a link for a pack's part.
    pub image: Option<String>,
    /// The photo the drawing was made from, to compare beside it. Stored like `image`.
    pub reference_image: Option<String>,
    #[serde(default)]
    pub ports: Vec<Port>,
    #[serde(default)]
    pub behaviours: Vec<Behaviour>,
    pub material: Option<Material>,
    /// Per `unit`
    pub price: Option<Price>,
    /// Dated observations, holding only what was recorded. The app itself never fetches prices.
    #[serde(default)]
    pub price_history: Vec<PriceObservation>,
    #[serde(default)]
    pub sources: BTreeMap<SourceId, Source>,
}

/// How a part looks on a canvas, derived from what's known about it
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum PartLookState {
    /// The SVG at true size
    DrawingAndSize,
    /// A plain box at true size with the name, plus the image inside if there is one
    SizeNoDrawing,
    /// The SVG inside a dashed box of a fixed marked size, with "size unknown"
    DrawingNoSize,
    /// A dashed box of a fixed marked size with the image inside and "size unknown"
    ImageNoSize,
    /// A dashed box of a fixed marked size with the name and "size unknown"
    Neither,
}

/// The one answer the canvas and the checks share
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PartLook {
    pub state: PartLookState,
    /// False for a dashed box: it never passes as real scale, and any measurement touching it is not verified
    pub is_true_scale: bool,
}

impl PartDefinition {
    /// Width and height known. Depth doesn't show on a canvas, so it doesn't decide the scale.
    fn has_size(&self) -> bool {
        return self.body.as_ref().is_some_and(|body| body.width.is_known() && body.height.is_known());
    }

    pub fn look(&self) -> PartLook {
        let state = match (self.has_size(), self.art.is_some(), self.image.is_some()) {
            (true, true, _) => PartLookState::DrawingAndSize,
            (true, false, _) => PartLookState::SizeNoDrawing,
            (false, true, _) => PartLookState::DrawingNoSize,
            (false, false, true) => PartLookState::ImageNoSize,
            (false, false, false) => PartLookState::Neither,
        };
        return PartLook {
            state,
            is_true_scale: self.has_size(),
        };
    }
}

/// The definition to store in a project: a copy with its drawing embedded, so the project opens without its pack
pub fn pin_definition(definition: &PartDefinition, pack: &crate::pack::Pack) -> PartDefinition {
    let mut pinned = definition.clone();
    pinned.art_svg = definition.art.as_ref().and_then(|path| pack.art.get(path)).cloned();
    return pinned;
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Link {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum StockUnit {
    Piece,
    M,
    M2,
    Kg,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Body {
    pub width: Fact<Millimetres>,
    pub height: Fact<Millimetres>,
    pub depth: Fact<Millimetres>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Port {
    pub id: PortId,
    pub name: String,
    pub kind: PortKindId,
    /// From the body's top-left
    pub x: Millimetres,
    pub y: Millimetres,
    #[serde(default)]
    pub facts: Facts,
}

/// `type` is open: a type no module knows survives loading and saving, is not analysed and is reported as not verified
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Behaviour {
    #[serde(rename = "type")]
    pub behaviour_type: String,
    #[serde(default)]
    pub facts: Facts,
}

/// What you draw with. `kind` is open, such as `cable` or `hose`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Material {
    pub kind: String,
    /// Lengths sold. Empty means cut to any length.
    #[serde(default)]
    pub roll_lengths: Vec<Metres>,
    #[serde(default)]
    pub facts: Facts,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Price {
    #[specta(type = specta_typescript::Number)]
    pub amount: f64,
    pub currency: CurrencyCode,
    pub date: Option<String>,
    pub link: Option<String>,
}

/// Who recorded a price: a person or an agent in this project, or a pack's author looking it up
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum RecordedBy {
    Person,
    Agent,
    Research,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PriceObservation {
    #[specta(type = specta_typescript::Number)]
    pub amount: f64,
    pub currency: CurrencyCode,
    pub date: String,
    pub seller: Option<String>,
    pub link: Option<String>,
    pub recorded_by: Option<RecordedBy>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Source {
    pub title: String,
    pub link: Option<String>,
    pub date: Option<String>,
    pub access: SourceAccess,
    /// How much of it was read when this was written. Unset for a part's own datasheet that needs no such label.
    #[serde(default)]
    pub reading: Option<SourceReading>,
    #[serde(default)]
    pub kind: Option<SourceKind>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum SourceAccess {
    Public,
    Registration,
    Paid,
    Private,
}

/// A number read second-hand is labelled as such, so nobody mistakes it for the standard's own text
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum SourceReading {
    Read,
    ReadPart,
    SecondHand,
    NotRead,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum SourceKind {
    Maker,
    Standard,
    Law,
    Physics,
    Derived,
}
