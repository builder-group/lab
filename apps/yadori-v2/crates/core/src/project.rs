//! The project file. Everything is keyed by ID in sorted maps, so a saved file diffs cleanly. Canvases are a list
//! because their order is the order a person sees them in.

use crate::fact::{Actor, Facts};
use crate::ids::{CanvasId, CurrencyCode, FrameId, GroupId, JointId, NoteId, PackId, PartId, PlacementId, PortId, RunId};
use crate::part::PartDefinition;
use crate::units::{Metres, Millimetres};
use serde::ser::SerializeStruct;
use serde::{Deserialize, Serialize, Serializer};
use specta::Type;
use std::collections::{BTreeMap, BTreeSet};

pub const PROJECT_FORMAT: &str = "yadori.project/1";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Project {
    pub format: String,
    pub parts: BTreeMap<PartId, ProjectPart>,
    pub canvases: Vec<Canvas>,
    pub placements: BTreeMap<PlacementId, Placement>,
    pub frames: BTreeMap<FrameId, Frame>,
    pub groups: BTreeMap<GroupId, Group>,
    pub runs: BTreeMap<RunId, Run>,
    pub joints: BTreeMap<JointId, Joint>,
    pub notes: BTreeMap<NoteId, Note>,
    pub scenario: Scenario,
    /// Dismissals by finding instance key. An agent's on an error is only a proposal: the check stays open until the
    /// person accepts it.
    pub dismissed: BTreeMap<String, Dismissal>,
    /// Conditions stated for the whole project. A connection's own conditions win over these.
    #[serde(default)]
    pub conditions: Facts,
}

impl Project {
    /// The project as the checks read it, with what's stated for all of it on every connection
    pub fn with_conditions_on_runs(&self) -> Self {
        let mut project = self.clone();
        for run in project.runs.values_mut() {
            let mut conditions = self.conditions.clone();
            conditions.extend(run.conditions.take().unwrap_or_default());
            run.conditions = Some(conditions);
        }
        return project;
    }

    /// A new project starts with one canvas
    pub fn empty() -> Self {
        return Self {
            format: PROJECT_FORMAT.to_string(),
            parts: BTreeMap::new(),
            canvases: vec![Canvas {
                id: CanvasId::new("canvas-1"),
                name: "Connections".to_string(),
                kind: CanvasKind::Connections,
            }],
            placements: BTreeMap::new(),
            frames: BTreeMap::new(),
            groups: BTreeMap::new(),
            runs: BTreeMap::new(),
            joints: BTreeMap::new(),
            notes: BTreeMap::new(),
            scenario: Scenario::default(),
            dismissed: BTreeMap::new(),
            conditions: Facts::new(),
        };
    }
}

/// Who dismissed a check, and why. Accepting an agent's proposal makes it the person's and keeps its reason.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Dismissal {
    pub by: Actor,
    pub reason: Option<String>,
    /// What the check read when it was dismissed. It reopens when that has materially changed, and a dismissal with none
    /// closes nothing. See `analysis/dismissal.rs`.
    #[serde(default)]
    pub against: Option<DismissedAgainst>,
}

/// A finding's severity, sentence, figures and what it concerned, at the moment it was dismissed
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DismissedAgainst {
    pub severity: crate::analysis::Severity,
    pub summary: String,
    /// The numbers in its working, by name
    #[specta(type = BTreeMap<String, Vec<specta_typescript::Number>>)]
    pub figures: BTreeMap<String, Vec<f64>>,
    /// The connections and placements it concerned
    pub about: Vec<String>,
}

/// One product or material on the parts list. The parts list belongs to the project and spans all canvases.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectPart {
    /// A pinned copy, so the project opens without its pack
    pub definition: PartDefinition,
    pub origin: Option<PartOrigin>,
    /// On top of what placements and runs need, in the part's unit
    #[specta(type = specta_typescript::Number)]
    pub extra_quantity: f64,
    pub purchase: Purchase,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PartOrigin {
    pub pack_id: PackId,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Purchase {
    pub status: PurchaseStatus,
    /// What was paid in all for this line
    pub price_paid: Option<Money>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum PurchaseStatus {
    Needed,
    Ordered,
    Bought,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Money {
    #[specta(type = specta_typescript::Number)]
    pub amount: f64,
    pub currency: CurrencyCode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Canvas {
    pub id: CanvasId,
    pub name: String,
    pub kind: CanvasKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum CanvasKind {
    /// Anything wired or piped
    Connections,
}

/// A part on a canvas. `x` and `y` are canvas coordinates of the part's top-left, also when it sits in a frame.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Placement {
    pub canvas_id: CanvasId,
    pub part_id: PartId,
    pub x: Millimetres,
    pub y: Millimetres,
    /// Quarter turns clockwise, 0 to 3
    pub rotation: u8,
    pub frame_id: Option<FrameId>,
    pub group_id: Option<GroupId>,
    pub label: Option<String>,
    /// Back to front on its canvas. Equal ones keep the order of their IDs.
    #[serde(default)]
    pub order: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Frame {
    pub canvas_id: CanvasId,
    pub name: String,
    pub x: Millimetres,
    pub y: Millimetres,
    pub width: Millimetres,
    pub height: Millimetres,
    /// Drawn distances inside this frame mean real distances
    pub is_real_size: bool,
    pub group_id: Option<GroupId>,
    /// The frame this one sits in. Frames nest.
    #[serde(default)]
    pub parent_id: Option<FrameId>,
}

/// Membership lives on the placements and frames, so it has one source of truth
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Group {
    pub name: String,
    /// The group this one sits in. Groups nest.
    #[serde(default)]
    pub parent_id: Option<GroupId>,
}

/// One physical cable or hose
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Run {
    pub canvas_id: CanvasId,
    /// A part with a `material` section, or null for undecided
    pub material_id: Option<PartId>,
    pub route: Vec<Point>,
    pub length: RunLength,
    pub extra_metres: Metres,
    /// A two-core cable is one run with two conductors
    pub conductors: Vec<Conductor>,
    pub conditions: Option<Facts>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Point {
    pub x: Millimetres,
    pub y: Millimetres,
}

/// `metres` is null when nothing says how long the run is, such as a connection with no route yet. A `drawn` length is
/// measured on the canvas and always an estimate: length-based checks use only a `confirmed` one.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunLength {
    pub metres: Option<Metres>,
    pub status: LengthStatus,
    /// Who confirmed it
    #[serde(default)]
    pub by: Option<Actor>,
}

/// By hand, as `skip_serializing_if` can't be exported to TypeScript. A drawn length has nobody to name.
impl Serialize for RunLength {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut length = serializer.serialize_struct("RunLength", 3)?;
        length.serialize_field("metres", &self.metres)?;
        length.serialize_field("status", &self.status)?;
        if let Some(by) = &self.by {
            length.serialize_field("by", by)?;
        }
        return length.end();
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum LengthStatus {
    Drawn,
    Confirmed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Conductor {
    pub a: PortRef,
    pub b: PortRef,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortRef {
    pub placement_id: PlacementId,
    pub port_id: PortId,
}

/// Two ports joined with no cable
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Joint {
    pub a: PortRef,
    pub b: PortRef,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Note {
    pub canvas_id: CanvasId,
    pub x: Millimetres,
    pub y: Millimetres,
    pub text: String,
}

/// Simulation inputs
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scenario {
    /// Loads and chargers switched on, and sources available, such as shore power or sun on a panel
    pub on: BTreeSet<PlacementId>,
    /// Switches and breakers opened. Everything else that conducts stays closed.
    #[serde(default)]
    pub open: BTreeSet<PlacementId>,
}
