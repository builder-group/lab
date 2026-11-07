//! Cable and fuse sizing: a pure function from one circuit's inputs to its result. Each test works out the size it would
//! need by itself, so the result can name the test that decided. Constants that are physics live here. Tables, margins
//! and assumed values come from the pack.

use crate::fact::FactValue;
use crate::ids::TableId;
use crate::pack::{Catalog, Rule, Table};
use crate::units::{Amps, Celsius, Percent, Ratio, SquareMillimetres, Volts};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

/// Copper's resistance rise per kelvin
const ALPHA: f64 = 0.00393;
/// The conventional limit on a fuse's overload point against the cable's capacity
const COORDINATION: f64 = 1.45;

pub const NOTICE: &str = "Have a qualified electrician check this system.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum Installation {
    FreeAir,
    OnSurface,
    Enclosed,
    InInsulation,
}

impl Installation {
    pub fn parse(text: &str) -> Option<Self> {
        return match text {
            "free-air" => Some(Self::FreeAir),
            "on-surface" => Some(Self::OnSurface),
            "enclosed" => Some(Self::Enclosed),
            "in-insulation" => Some(Self::InInsulation),
            _ => None,
        };
    }

    fn column(self) -> usize {
        return match self {
            Self::FreeAir => 0,
            Self::OnSurface => 1,
            Self::Enclosed => 2,
            Self::InInsulation => 3,
        };
    }

    pub fn is_sheathed(self) -> bool {
        return matches!(self, Self::Enclosed | Self::InInsulation);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum CircuitClass {
    Main,
    Charge,
    DcdcInput,
    Critical,
    General,
    Pv,
    Ac,
}

impl CircuitClass {
    pub fn id(self) -> &'static str {
        return match self {
            Self::Main => "main",
            Self::Charge => "charge",
            Self::DcdcInput => "dcdc-input",
            Self::Critical => "critical",
            Self::General => "general",
            Self::Pv => "pv",
            Self::Ac => "ac",
        };
    }

    pub fn parse(text: &str) -> Option<Self> {
        return [Self::Main, Self::Charge, Self::DcdcInput, Self::Critical, Self::General, Self::Pv, Self::Ac].into_iter().find(|class| class.id() == text);
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct FuseFamily {
    pub id: String,
    pub name: String,
    pub max_voltage: Option<f64>,
    /// `(voltage, amps)` as published. Empty means no value is published.
    pub interrupt: Vec<(f64, f64)>,
    pub k2: Option<f64>,
    /// `(from A, to A, multiple)` at which opening within 5 s is guaranteed
    pub m5: Vec<(f64, f64, f64)>,
    /// Above this rating the family only protects against short circuits
    pub overload_up_to: Option<f64>,
    pub steps: Vec<f64>,
    pub margin: f64,
    pub ratings: BTreeMap<u64, FuseRatingData>,
    /// Whose sheet the family's figures come from. A part that states only its family is judged by these, so it's said.
    pub source: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct FuseRatingData {
    pub i2t: Option<f64>,
    pub cold_resistance: Option<f64>,
}

impl FuseFamily {
    /// Says a figure reached a check through this table and not from the part
    pub fn typical(&self, what: &str) -> String {
        return format!("{what} is typical for {}, from {}: the part states none of its own", self.name, self.source.as_deref().unwrap_or("this family's table"));
    }

    /// The rating this family publishes at a voltage: the entry at the lowest published voltage at or above it
    pub fn interrupt_at(&self, voltage: f64) -> Option<f64> {
        return self.interrupt.iter().filter(|(rated, _)| *rated >= voltage).min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, amps)| *amps);
    }

    pub fn m5_at(&self, rating: f64) -> Option<f64> {
        return self.m5.iter().find(|(from, to, _)| rating >= *from && rating <= *to).map(|(_, _, multiple)| *multiple);
    }

    pub fn rating_data(&self, rating: f64) -> FuseRatingData {
        return self.ratings.get(&rating_key(rating)).copied().unwrap_or_default();
    }

    pub fn is_short_circuit_only(&self, rating: f64) -> bool {
        return self.overload_up_to.is_some_and(|limit| rating > limit);
    }

    fn next_step(&self, minimum: f64) -> Option<f64> {
        return self.steps.iter().copied().find(|step| *step >= minimum - 1e-9);
    }
}

fn rating_key(rating: f64) -> u64 {
    return (rating * 10.0).round() as u64;
}

#[derive(Debug, Clone, PartialEq)]
pub struct DropLimit {
    pub voltage: Option<f64>,
    pub target: f64,
    pub hard: f64,
    pub advisory: f64,
    pub is_percent: bool,
    pub is_derived: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CableType {
    pub id: String,
    pub max_temperature: Option<f64>,
    pub short_circuit_temperature: Option<f64>,
    pub rated_voltage: Option<f64>,
    pub nominal_limit: Option<f64>,
    pub required_installation: Option<Installation>,
}

/// All the pack data the sizing reads
#[derive(Debug, Clone, PartialEq)]
pub struct SizingData {
    /// `(area, [free air, on surface, enclosed, in insulation])`, ascending
    pub ampacity: Vec<(f64, [Option<f64>; 4])>,
    pub resistance: Vec<(f64, f64)>,
    /// `(circuits, [bunched, touching, spaced])`, ascending
    pub grouping: Vec<(f64, [Option<f64>; 3])>,
    pub drop_limits: Vec<(CircuitClass, DropLimit)>,
    pub families: Vec<FuseFamily>,
    pub cable_types: Vec<CableType>,
    pub settings: BTreeMap<String, f64>,
}

const SIZING_TABLES: [&str; 7] = ["ampacity", "resistance", "grouping", "voltageDrop", "fuseFamilies", "cableTypes", "settings"];

impl SizingData {
    pub fn table_params() -> &'static [&'static str] {
        return &SIZING_TABLES;
    }

    /// Reads the tables a `cable-sizing` rule names. Says what's missing instead of filling it in.
    pub fn from_rule(rule: &Rule, catalog: &Catalog) -> Result<Self, String> {
        let table = |param: &str| -> Result<&Table, String> {
            let id = rule.params.get(param).and_then(FactValue::as_text).ok_or_else(|| format!("the rule has no `{param}` table"))?;
            return catalog.table(&TableId::new(id)).ok_or_else(|| format!("the table `{id}` isn't in any loaded pack"));
        };
        let mut data = Self {
            ampacity: Vec::new(),
            resistance: Vec::new(),
            grouping: Vec::new(),
            drop_limits: Vec::new(),
            families: Vec::new(),
            cable_types: Vec::new(),
            settings: BTreeMap::new(),
        };
        for row in &table("ampacity")?.rows {
            let area = number(row, 0).ok_or("an ampacity row has no size")?;
            data.ampacity.push((area, [number(row, 1), number(row, 2), number(row, 3), number(row, 4)]));
        }
        for row in &table("resistance")?.rows {
            data.resistance.push((number(row, 0).ok_or("a resistance row has no size")?, number(row, 1).ok_or("a resistance row has no value")?));
        }
        for row in &table("grouping")?.rows {
            data.grouping.push((number(row, 0).ok_or("a grouping row has no count")?, [number(row, 1), number(row, 2), number(row, 3)]));
        }
        for row in &table("voltageDrop")?.rows {
            let class = text(row, 0).and_then(CircuitClass::parse).ok_or("a voltage drop row has an unknown class")?;
            let is_percent = number(row, 5).is_some();
            let offset = if is_percent { 5 } else { 2 };
            let (Some(target), Some(hard), Some(advisory)) = (number(row, offset), number(row, offset + 1), number(row, offset + 2)) else {
                return Err("a voltage drop row is incomplete".to_string());
            };
            let limit = DropLimit {
                voltage: number(row, 1),
                target,
                hard,
                advisory,
                is_percent,
                is_derived: matches!(row.get(8), Some(Some(FactValue::Flag(true)))),
            };
            data.drop_limits.push((class, limit));
        }
        for row in &table("fuseFamilies")?.rows {
            data.families.push(parse_family(row).ok_or("a fuse family row is malformed")?);
        }
        for row in &table("cableTypes")?.rows {
            data.cable_types.push(CableType {
                id: text(row, 0).ok_or("a cable type has no id")?.to_string(),
                max_temperature: number(row, 1),
                short_circuit_temperature: number(row, 2),
                rated_voltage: number(row, 3),
                nominal_limit: number(row, 4),
                required_installation: text(row, 5).and_then(Installation::parse),
            });
        }
        for row in &table("settings")?.rows {
            let name = text(row, 0).ok_or("a setting has no name")?;
            data.settings.insert(name.to_string(), number(row, 1).ok_or("a setting has no value")?);
        }
        for name in ["assumedAmbient", "assumedCircuits", "assumedMaxTemperature", "assumedShortCircuitTemperature", "assumedEfficiency", "assumedK2", "lowVoltageRatio", "connectionCount", "connectionResistance", "pvIscFactor", "maxSingleConductor"] {
            if !data.settings.contains_key(name) {
                return Err(format!("the settings table has no `{name}`"));
            }
        }
        return Ok(data);
    }

    pub fn setting(&self, name: &str) -> f64 {
        return self.settings.get(name).copied().unwrap_or(f64::NAN);
    }

    pub fn family(&self, id: &str) -> Option<&FuseFamily> {
        return self.families.iter().find(|family| family.id == id);
    }

    pub fn cable_type(&self, id: &str) -> Option<&CableType> {
        return self.cable_types.iter().find(|cable| cable.id == id);
    }

    pub fn sizes(&self) -> impl Iterator<Item = f64> + '_ {
        return self.ampacity.iter().map(|(area, _)| *area);
    }

    /// The current a size carries. A size between two rows, as AWG sizes are, reads between them.
    pub fn base_current(&self, area: f64, installation: Installation) -> Option<f64> {
        if let Some((_, cells)) = self.ampacity.iter().find(|(size, _)| same(*size, area)) {
            return cells[installation.column()];
        }
        let below = self.ampacity.iter().filter(|(size, _)| *size < area).max_by(|a, b| a.0.total_cmp(&b.0))?;
        let above = self.ampacity.iter().filter(|(size, _)| *size > area).min_by(|a, b| a.0.total_cmp(&b.0))?;
        let (low, high) = (below.1[installation.column()]?, above.1[installation.column()]?);
        return Some(low + (high - low) * (area - below.0) / (above.0 - below.0));
    }

    /// Resistance goes with copper area, so a size between two rows scales from the row below it
    pub fn resistance_20(&self, area: f64) -> Option<f64> {
        if let Some((_, value)) = self.resistance.iter().find(|(size, _)| same(*size, area)) {
            return Some(*value);
        }
        let row = self.resistance.iter().filter(|(size, _)| *size < area).max_by(|a, b| a.0.total_cmp(&b.0)).or_else(|| self.resistance.iter().min_by(|a, b| a.0.total_cmp(&b.0)))?;
        return Some(row.1 * row.0 / area);
    }

    /// Says how a size between the table's rows is read. Null for a size that has a row.
    pub fn between_rows(&self, area: f64) -> Option<(f64, f64)> {
        if self.ampacity.iter().any(|(size, _)| same(*size, area)) {
            return None;
        }
        let below = self.ampacity.iter().map(|(size, _)| *size).filter(|size| *size < area).fold(f64::NEG_INFINITY, f64::max);
        let above = self.ampacity.iter().map(|(size, _)| *size).filter(|size| *size > area).fold(f64::INFINITY, f64::min);
        return (below.is_finite() && above.is_finite()).then_some((below, above));
    }

    /// Between two rows the lower factor applies, so a count rounds up to the next row
    pub fn group_factor(&self, circuits: u32, installation: Installation) -> f64 {
        let column = match installation {
            Installation::Enclosed | Installation::InInsulation => 0,
            Installation::OnSurface => 1,
            Installation::FreeAir => 2,
        };
        let count = f64::from(circuits.max(1));
        let row = self.grouping.iter().find(|(rows_count, _)| *rows_count >= count);
        let bunched = |row: &(f64, [Option<f64>; 3])| row.1[0];
        return match row {
            // A column that stops early falls back to the bunched factor, which is stricter
            Some(row) => row.1[column].or_else(|| bunched(row)).unwrap_or(f64::NAN),
            None => self.grouping.last().and_then(bunched).map(|last| last * self.grouping.last().map(|(top, _)| (top / count).sqrt()).unwrap_or(1.0)).unwrap_or(f64::NAN),
        };
    }

    fn drop_limit(&self, class: CircuitClass, voltage: f64) -> Option<&DropLimit> {
        return self.drop_limits.iter().filter(|(row_class, _)| *row_class == class).map(|(_, limit)| limit).find(|limit| limit.voltage.is_none_or(|row_voltage| (row_voltage - voltage).abs() < 0.5));
    }
}

fn same(a: f64, b: f64) -> bool {
    return (a - b).abs() < 1e-9;
}

fn number(row: &[Option<FactValue>], index: usize) -> Option<f64> {
    return row.get(index)?.as_ref()?.as_number();
}

fn text(row: &[Option<FactValue>], index: usize) -> Option<&str> {
    return row.get(index)?.as_ref()?.as_text();
}

fn parse_family(row: &[Option<FactValue>]) -> Option<FuseFamily> {
    let list = |index: usize| -> &[FactValue] { row.get(index).and_then(Option::as_ref).and_then(FactValue::as_list).unwrap_or(&[]) };
    let field = |item: &FactValue, name: &str| item.field(name).and_then(FactValue::as_number);
    let mut ratings = BTreeMap::new();
    for item in list(9) {
        ratings.insert(
            rating_key(field(item, "rating")?),
            FuseRatingData {
                i2t: field(item, "i2t"),
                cold_resistance: field(item, "coldResistance"),
            },
        );
    }
    return Some(FuseFamily {
        id: text(row, 0)?.to_string(),
        name: text(row, 1)?.to_string(),
        max_voltage: number(row, 2),
        interrupt: list(3).iter().filter_map(|item| Some((field(item, "voltage")?, field(item, "amps")?))).collect(),
        k2: number(row, 4),
        m5: list(5).iter().filter_map(|item| Some((field(item, "fromA")?, field(item, "toA")?, field(item, "m5")?))).collect(),
        overload_up_to: number(row, 6),
        steps: list(7).iter().filter_map(FactValue::as_number).collect(),
        margin: number(row, 8)?,
        ratings,
        source: text(row, 10).map(str::to_string),
    });
}

/// A row of a device's cable table: up to this length, this size, `parallel` conductors of it
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DeviceCableRow {
    pub max_length: f64,
    pub area: f64,
    pub parallel: u32,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct DeviceLimits {
    pub fuse_min: Option<f64>,
    pub fuse_max: Option<f64>,
    /// A single recommended value, which also caps the rating
    pub fuse_value: Option<f64>,
    pub cable_table: Vec<DeviceCableRow>,
    /// The fuse and cable a maker prints as a pair: `(fuse, area, parallel)`
    pub maker_pair: Option<(f64, f64, u32)>,
    pub terminal_max: Option<f64>,
    pub required_insulation: Option<f64>,
    pub max_drop: Option<f64>,
    pub min_voltage: Option<f64>,
    pub has_internal_fuse: bool,
    pub allows_parallel: bool,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct CableInput {
    pub max_temperature: Option<f64>,
    pub short_circuit_temperature: Option<f64>,
    pub rated_voltage: Option<f64>,
    pub nominal_limit: Option<f64>,
    /// The maker's rating with stated conditions: `(area, amps)`
    pub maker_ratings: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PvInput {
    pub isc: f64,
    pub imp: f64,
    pub strings: u32,
    pub vmp: f64,
}

/// What a circuit is. Every field that can be unknown is optional, and the result says what was assumed.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CircuitInput {
    pub class: Option<CircuitClass>,
    pub nominal_voltage: Option<f64>,
    pub max_voltage: Option<f64>,
    pub low_voltage: Option<f64>,
    pub ib: Option<f64>,
    pub ivd: Option<f64>,
    pub i_peak: Option<f64>,
    pub pv: Option<PvInput>,
    pub length: Option<f64>,
    pub installation: Option<Installation>,
    pub ambient: Option<f64>,
    pub circuits: Option<u32>,
    pub cable: Option<CableInput>,
    pub fuse_family: Option<String>,
    pub no_fuse: bool,
    pub device: DeviceLimits,
    pub connections: Option<u32>,
    pub extra_resistance: f64,
    pub isc: Option<f64>,
    pub is_lithium: bool,
    pub is_first_on_bank: bool,
    pub is_vehicle_side: bool,
    /// The most a source can push through this cable when it fails, such as a converter's output
    pub source_limit: Option<f64>,
    /// Parallel strings of the bank this run belongs to, with the main cable's size, for the main cable check
    pub strings: Option<(u32, f64)>,
    /// Facts about what was assumed before this function, such as an efficiency
    pub assumptions: Vec<Assumption>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Assumption {
    pub id: String,
    pub text: String,
}

impl Assumption {
    pub fn new(id: &str, text: impl Into<String>) -> Self {
        return Self { id: id.to_string(), text: text.into() };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum SizingTest {
    Current,
    VoltageDropTarget,
    VoltageDropHard,
    VoltageDropAdvisory,
    Coordination,
    ShortCircuit,
    FarEndFault,
    DeviceMinimum,
}

impl SizingTest {
    pub fn id(self) -> &'static str {
        return match self {
            Self::Current => "current",
            Self::VoltageDropTarget => "voltage-drop-target",
            Self::VoltageDropHard => "voltage-drop-hard",
            Self::VoltageDropAdvisory => "voltage-drop-advisory",
            Self::Coordination => "coordination",
            Self::ShortCircuit => "short-circuit",
            Self::FarEndFault => "far-end-fault",
            Self::DeviceMinimum => "device-minimum",
        };
    }

    pub fn plain(self) -> &'static str {
        return match self {
            Self::Current => "current capacity",
            Self::VoltageDropTarget => "voltage drop",
            Self::VoltageDropHard => "the voltage drop limit",
            Self::VoltageDropAdvisory => "the 2.5 % voltage drop advice",
            Self::Coordination => "fuse coordination",
            Self::ShortCircuit => "short-circuit withstand",
            Self::FarEndFault => "a fault at the far end",
            Self::DeviceMinimum => "the device maker's minimum",
        };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum TestAnswer {
    Sized,
    /// No size in the list meets it
    NoSize,
    NotVerified,
    NotApplicable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TestSize {
    pub test: SizingTest,
    pub size: Option<SquareMillimetres>,
    pub answer: TestAnswer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum SizingStatus {
    SuggestedVerifiedTestsOnly,
    SuggestedWithAssumptions,
    NotVerified,
    Conflict,
    NoSuggestion,
}

/// `met` never means safe: only that this one comparison held with the numbers known
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum CheckAnswer {
    Met,
    NotMet,
    NotVerified,
    NotApplicable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SizingStatuses {
    pub interrupt: CheckAnswer,
    pub voltage: CheckAnswer,
    pub temperature: CheckAnswer,
    pub surge: CheckAnswer,
    pub main_cable: CheckAnswer,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FuseChoice {
    pub family: String,
    pub family_name: String,
    pub rating: Amps,
    pub is_short_circuit_only: bool,
}

/// The numbers at the suggested size
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SizingValues {
    pub ib: Amps,
    pub ivd: Amps,
    pub iz: Option<Amps>,
    pub f_t: Ratio,
    pub f_g: Ratio,
    pub voltage_drop: Option<Volts>,
    pub voltage_drop_percent: Option<Percent>,
    pub conductor_temperature: Option<Celsius>,
    pub voltage_drop_at_minimum_size: Option<Volts>,
    pub i_peak: Option<Amps>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SizingAlternative {
    pub label: String,
    pub size: SquareMillimetres,
    pub parallel: u32,
    pub fuse: Option<Amps>,
    pub tests_failed: Vec<SizingTest>,
    pub voltage_drop: Option<Volts>,
}

/// The full answer for one circuit, the same in the app, the CLI and agents
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CircuitSizing {
    pub status: SizingStatus,
    pub reason: Option<String>,
    pub suggested: Option<SquareMillimetres>,
    pub minimum_size: Option<SquareMillimetres>,
    pub parallel: u32,
    pub fuse: Option<FuseChoice>,
    pub deciding: Vec<SizingTest>,
    pub per_test: Vec<TestSize>,
    pub values: Option<SizingValues>,
    pub statuses: Option<SizingStatuses>,
    pub assumptions: Vec<Assumption>,
    pub alternatives: Vec<SizingAlternative>,
    pub flags: Vec<String>,
    pub options: Vec<String>,
    pub guidance: Vec<String>,
    pub notice: String,
}

impl CircuitSizing {
    pub fn without_size(status: SizingStatus, reason: &str, assumptions: Vec<Assumption>) -> Self {
        return Self {
            status,
            reason: Some(reason.to_string()),
            suggested: None,
            minimum_size: None,
            parallel: 1,
            fuse: None,
            deciding: Vec::new(),
            per_test: Vec::new(),
            values: None,
            statuses: None,
            assumptions,
            alternatives: Vec::new(),
            flags: Vec::new(),
            options: Vec::new(),
            guidance: Vec::new(),
            notice: NOTICE.to_string(),
        };
    }

    pub fn test_size(&self, test: SizingTest) -> Option<f64> {
        return self.per_test.iter().find(|entry| entry.test == test).and_then(|entry| entry.size).map(|size| size.0);
    }

    pub fn has_flag(&self, flag: &str) -> bool {
        return self.flags.iter().any(|candidate| candidate == flag);
    }
}

/// The ambient factor, from the cable's own temperature limit, capped at 1. Null when the ambient reaches the limit.
pub fn temperature_factor(max_temperature: f64, ambient: f64) -> Option<f64> {
    let ratio = (max_temperature - ambient) / (max_temperature - 30.0);
    if ratio <= 0.0 {
        return None;
    }
    return Some(ratio.sqrt().min(1.0));
}

/// The adiabatic constant for copper
pub fn adiabatic_k(start: f64, end: f64) -> f64 {
    return 226.0 * (1.0 + (end - start) / (234.5 + start)).ln().sqrt();
}

/// One candidate's physics under fixed conditions
#[derive(Debug, Clone)]
pub struct Conditions<'a> {
    pub data: &'a SizingData,
    pub installation: Installation,
    pub ambient: f64,
    pub circuits: u32,
    pub max_temperature: f64,
    pub maker_ratings: &'a [(f64, f64)],
    pub ivd: f64,
    pub length: Option<f64>,
    pub contacts: f64,
}

impl Conditions<'_> {
    pub fn f_t(&self) -> Option<f64> {
        return temperature_factor(self.max_temperature, self.ambient);
    }

    pub fn f_g(&self) -> f64 {
        return self.data.group_factor(self.circuits, self.installation);
    }

    /// The current a size carries here, with `parallel` conductors of it. The stricter of the table and the maker's value.
    pub fn iz(&self, area: f64, parallel: u32) -> Option<f64> {
        let base = self.data.base_current(area, self.installation)?;
        let maker = self.maker_ratings.iter().find(|(size, _)| same(*size, area)).map(|(_, amps)| *amps);
        let base = maker.map_or(base, |value| value.min(base));
        return self.iz_from_base(base, parallel);
    }

    fn iz_from_base(&self, base: f64, parallel: u32) -> Option<f64> {
        let f_p = if parallel > 1 { self.data.group_factor(parallel, self.installation) } else { 1.0 };
        return Some(base * self.f_t()? * self.f_g() * f64::from(parallel) * f_p);
    }

    /// The estimated conductor temperature, from the same heating logic as the ambient factor
    pub fn conductor_temperature(&self, area: f64, parallel: u32) -> Option<f64> {
        let iz = self.iz(area, parallel)?;
        return Some((self.ambient + (self.max_temperature - self.ambient) * (self.ivd / iz).powi(2)).min(self.max_temperature));
    }

    /// The cable's resistance at this temperature, in mΩ per metre
    pub fn resistance_at(&self, area: f64, temperature: f64) -> Option<f64> {
        return Some(self.data.resistance_20(area)? * (1.0 + ALPHA * (temperature - 20.0)));
    }

    pub fn voltage_drop(&self, area: f64, parallel: u32) -> Option<f64> {
        let theta = self.conductor_temperature(area, parallel)?;
        let r = self.resistance_at(area, theta)?;
        return Some(self.ivd * (2.0 * self.length? * r / f64::from(parallel) + self.contacts) / 1000.0);
    }

    /// The drop with the conductor at the air's temperature, with no heating from the current
    pub fn cold_voltage_drop(&self, area: f64, parallel: u32) -> Option<f64> {
        let r = self.resistance_at(area, self.ambient)?;
        return Some(self.ivd * (2.0 * self.length? * r / f64::from(parallel) + self.contacts) / 1000.0);
    }

    pub fn far_end_current(&self, area: f64, voltage: f64) -> Option<f64> {
        let r = self.resistance_at(area, self.max_temperature)?;
        return Some(voltage / (2.0 * self.length? * r / 1000.0));
    }

    fn smallest(&self, test: impl Fn(f64) -> bool) -> Option<f64> {
        return self.data.sizes().find(|area| test(*area));
    }
}

struct Limits {
    target: f64,
    hard: f64,
    advisory: f64,
    is_derived: bool,
}

fn drop_limits(input: &CircuitInput, class: CircuitClass, voltage: f64, data: &SizingData) -> Option<Limits> {
    let row = data.drop_limit(class, voltage)?;
    let reference = if row.is_percent { input.pv.map_or(voltage, |pv| pv.vmp) / 100.0 } else { 1.0 };
    let mut limits = Limits {
        target: row.target * reference,
        hard: row.hard * reference,
        advisory: row.advisory * reference,
        is_derived: row.is_derived,
    };
    if let Some(device) = input.device.max_drop {
        limits.target = limits.target.min(device);
        limits.hard = limits.hard.min(device);
    }
    return Some(limits);
}

/// Picks a family by the order in the pack: it must take the voltage, reach the rating without a large jump past it and
/// protect against overload there. The first device on a lithium bank is the exception, because of its fault current.
fn pick_family<'a>(input: &CircuitInput, minimum: f64, voltage: f64, data: &'a SizingData) -> Option<&'a FuseFamily> {
    if input.is_first_on_bank && input.is_lithium {
        if let Some(family) = data.family("class-t") {
            return Some(family);
        }
    }
    let fits = |family: &&FuseFamily| -> bool {
        if family.max_voltage.is_none_or(|limit| limit < voltage) {
            return false;
        }
        if family.interrupt.is_empty() && family.k2.is_none() {
            return false;
        }
        let Some(step) = family.next_step(minimum) else {
            return false;
        };
        let cap = input.device.fuse_max.or(input.device.fuse_value);
        return !family.is_short_circuit_only(step) && step <= (minimum * 1.5).max(minimum + 5.0) && cap.is_none_or(|limit| step <= limit);
    };
    return data.families.iter().find(fits);
}

pub fn size_circuit(input: &CircuitInput, data: &SizingData) -> CircuitSizing {
    let mut assumptions = input.assumptions.clone();

    // STEP 0 and 1: what's known
    let Some(nominal) = input.nominal_voltage else {
        return CircuitSizing::without_size(SizingStatus::NoSuggestion, "voltage-needed", assumptions);
    };
    let mut flags: Vec<String> = Vec::new();
    let mut alternatives: Vec<SizingAlternative> = Vec::new();
    let pv_factor = data.setting("pvIscFactor");
    let (ib, ivd, ib_without_factor) = match input.pv {
        Some(pv) => {
            flags.push("isc-factor-unverified".to_string());
            (Some(pv.isc * f64::from(pv.strings) * pv_factor), Some(pv.imp * f64::from(pv.strings)), Some(pv.isc * f64::from(pv.strings)))
        }
        None => (input.ib, input.ivd.or(input.ib), None),
    };
    let (Some(ib), Some(ivd)) = (ib, ivd) else {
        return CircuitSizing::without_size(SizingStatus::NoSuggestion, "current-needed", assumptions);
    };
    let class = match input.class {
        Some(class) => class,
        None => {
            assumptions.push(Assumption::new("circuit-class", "Circuit type unknown, assumed general wiring"));
            CircuitClass::General
        }
    };

    let installation = match input.installation {
        Some(installation) => installation,
        None => {
            assumptions.push(Assumption::new("installation", "Installation unknown, assumed inside insulation"));
            Installation::InInsulation
        }
    };
    let ambient = match input.ambient {
        Some(ambient) => ambient,
        None => {
            let assumed = data.setting("assumedAmbient");
            assumptions.push(Assumption::new("ambient", format!("Temperature unknown, assumed {assumed:.0} °C")));
            assumed
        }
    };
    let circuits = match input.circuits {
        Some(circuits) => circuits,
        None => {
            let assumed = data.setting("assumedCircuits") as u32;
            assumptions.push(Assumption::new("bundling", format!("Bundling unknown, assumed {assumed} circuits")));
            assumed
        }
    };
    let no_cable = CableInput::default();
    let cable = input.cable.as_ref().unwrap_or(&no_cable);
    let max_temperature = match cable.max_temperature {
        Some(value) => value,
        None => {
            let assumed = data.setting("assumedMaxTemperature");
            assumptions.push(Assumption::new("cable", format!("Cable unknown, assumed {assumed:.0} °C class 5 copper")));
            assumed
        }
    };
    let short_circuit_temperature = cable.short_circuit_temperature.unwrap_or_else(|| data.setting("assumedShortCircuitTemperature"));

    // STEP 2: limits
    let Some(limits) = drop_limits(input, class, nominal, data) else {
        return CircuitSizing::without_size(SizingStatus::NoSuggestion, "voltage-class-unsupported", assumptions);
    };
    if limits.is_derived {
        flags.push("derived-limit".to_string());
    }
    let max_voltage = input.max_voltage.unwrap_or(nominal);

    // STEP 3 and 4: the fuse
    let mut fuse: Option<(&FuseFamily, f64)> = None;
    if !input.no_fuse {
        let named = input.fuse_family.as_deref().and_then(|id| data.family(id));
        if input.fuse_family.is_some() && named.is_none() {
            flags.push("fuse-family-unknown".to_string());
        }
        let probe_minimum = ib * 1.25;
        let family = named.or_else(|| pick_family(input, probe_minimum.max(input.device.fuse_min.unwrap_or(0.0)), max_voltage, data));
        let Some(family) = family else {
            return CircuitSizing::without_size(SizingStatus::Conflict, "no-fuse-family", assumptions);
        };
        if named.is_none() {
            assumptions.push(Assumption::new("fuse-family", format!("Fuse family not chosen yet, assumed {}", family.name)));
        }
        let minimum = (family.margin * ib).max(input.device.fuse_min.unwrap_or(0.0));
        let Some(mut rating) = family.next_step(minimum) else {
            return CircuitSizing::without_size(SizingStatus::Conflict, "fuse-family-too-small", assumptions);
        };
        let cap = match (input.device.fuse_max, input.device.fuse_value) {
            (Some(max), Some(value)) => Some(max.min(value)),
            (Some(max), None) => Some(max),
            (None, value) => value,
        };
        if let Some(cap) = cap {
            if rating > cap {
                if family.steps.iter().all(|step| *step > cap) {
                    // The family comes no smaller. The device's own fuse has to be nearer to it.
                    flags.push("device-fuse-not-in-family".to_string());
                } else if cap >= ib {
                    rating = cap;
                    flags.push("margin-not-met".to_string());
                } else {
                    return CircuitSizing::without_size(SizingStatus::Conflict, "device-fuse-below-ib", assumptions);
                }
            }
        }
        if family.is_short_circuit_only(rating) {
            flags.push("short-circuit-only".to_string());
        }
        fuse = Some((family, rating));
    }

    // Each test by itself
    let connection_count = input.connections.unwrap_or(data.setting("connectionCount") as u32);
    let fuse_cold = fuse.and_then(|(family, rating)| family.rating_data(rating).cold_resistance).unwrap_or(0.0);
    let base_contacts = f64::from(connection_count) * data.setting("connectionResistance") + input.extra_resistance;
    let conditions = Conditions {
        data,
        installation,
        ambient,
        circuits,
        max_temperature,
        maker_ratings: &cable.maker_ratings,
        ivd,
        length: input.length,
        contacts: base_contacts + fuse_cold,
    };
    let Some(f_t) = conditions.f_t() else {
        let mut result = CircuitSizing::without_size(SizingStatus::Conflict, "ambient-at-or-above-cable-limit", assumptions);
        result.options.push("Choose a cable rated for this temperature, or route it through a cooler place.".to_string());
        return result;
    };
    let f_g = conditions.f_g();

    let k2 = fuse.map(|(family, _)| family.k2.unwrap_or_else(|| data.setting("assumedK2")));
    if let Some((family, _)) = fuse.filter(|(family, _)| family.k2.is_none()) {
        assumptions.push(Assumption::new("k2", format!("{} doesn't publish its overload point, assumed it opens at {:.2} times its rating", family.name, data.setting("assumedK2"))));
    }

    let coordinates = |area: f64, parallel: u32, rating: f64, k2: f64, conditions: &Conditions| -> bool { conditions.iz(area, parallel).is_some_and(|iz| rating <= iz + 1e-9 && k2 * rating <= COORDINATION * iz + 1e-9) };

    let t1 = conditions.smallest(|area| conditions.iz(area, 1).is_some_and(|iz| iz >= ib));
    let t3 = fuse.and_then(|(_, rating)| conditions.smallest(|area| coordinates(area, 1, rating, k2.unwrap_or(f64::NAN), &conditions)));
    let by_drop = |limit: f64| conditions.smallest(|area| conditions.voltage_drop(area, 1).is_some_and(|drop| drop <= limit));
    let t2_target = by_drop(limits.target);
    let t2_hard = by_drop(limits.hard);
    let t2_advisory = by_drop(limits.advisory);
    let has_length = input.length.is_some();

    let i2t = fuse.and_then(|(family, rating)| family.rating_data(rating).i2t);
    let k = adiabatic_k(max_temperature, short_circuit_temperature);
    let t4 = i2t.and_then(|value| conditions.smallest(|area| area >= value.sqrt() / k));

    let m5 = fuse.and_then(|(family, rating)| family.m5_at(rating).map(|multiple| multiple * rating));
    let fault_voltage = input.low_voltage.unwrap_or(nominal);
    let t4b = m5.and_then(|needed| conditions.smallest(|area| conditions.far_end_current(area, fault_voltage).is_some_and(|current| current >= needed)));

    let row = input.length.and_then(|length| input.device.cable_table.iter().filter(|row| row.max_length >= length - 1e-9).min_by(|a, b| a.max_length.total_cmp(&b.max_length))).copied();
    if !input.device.cable_table.is_empty() && has_length && row.is_none() {
        flags.push("longer-than-device-table".to_string());
    }
    // A row of 2 x A needs the same copper as one conductor when the size is compared as a single cable
    let t5_reported = row.map(|row| row.area);
    let t5 = row.and_then(|row| conditions.smallest(|area| area >= row.area * f64::from(row.parallel) - 1e-9));

    let answer = |size: Option<f64>, applies: bool, verifiable: bool| -> TestAnswer {
        return match (applies, verifiable, size) {
            (false, _, _) => TestAnswer::NotApplicable,
            (true, false, _) => TestAnswer::NotVerified,
            (true, true, Some(_)) => TestAnswer::Sized,
            (true, true, None) => TestAnswer::NoSize,
        };
    };
    let entry = |test: SizingTest, size: Option<f64>, applies: bool, verifiable: bool| TestSize {
        test,
        size: size.map(SquareMillimetres),
        answer: answer(size, applies, verifiable),
    };
    let per_test = vec![
        entry(SizingTest::Current, t1, true, true),
        entry(SizingTest::VoltageDropTarget, t2_target, true, has_length),
        entry(SizingTest::VoltageDropHard, t2_hard, true, has_length),
        entry(SizingTest::VoltageDropAdvisory, t2_advisory, true, has_length),
        entry(SizingTest::Coordination, t3, fuse.is_some(), true),
        entry(SizingTest::ShortCircuit, t4, fuse.is_some(), i2t.is_some()),
        entry(SizingTest::FarEndFault, t4b, fuse.is_some(), has_length && m5.is_some()),
        entry(SizingTest::DeviceMinimum, t5_reported, !input.device.cable_table.is_empty(), has_length && row.is_some()),
    ];

    let limit_tests = [(SizingTest::Current, t1), (SizingTest::Coordination, t3), (SizingTest::ShortCircuit, t4), (SizingTest::FarEndFault, t4b), (SizingTest::DeviceMinimum, t5)];
    let largest = |tests: &[(SizingTest, Option<f64>)]| tests.iter().filter_map(|(_, size)| *size).fold(None, |best: Option<f64>, size| Some(best.map_or(size, |current| current.max(size))));
    let mut suggest_tests = limit_tests.to_vec();
    suggest_tests.push((SizingTest::VoltageDropTarget, t2_target));
    let mut limit_with_drop = limit_tests.to_vec();
    limit_with_drop.push((SizingTest::VoltageDropHard, t2_hard));

    // A test that applies but that no size meets
    let no_size = (t1.is_none()) || (fuse.is_some() && t3.is_none()) || (has_length && t2_hard.is_none());
    let parallel_needed = no_size;
    let max_single = data.setting("maxSingleConductor");

    let mut suggested = largest(&suggest_tests);
    let mut minimum_size = largest(&limit_with_drop);
    let mut parallel = 1u32;

    // Two conductors, offered when one would be very large or can't do it
    let parallel_choice = {
        let rating = fuse.map(|(_, rating)| rating);
        conditions.smallest(|area| {
            let carries = conditions.iz(area, 2).is_some_and(|iz| iz >= ib);
            let protected = rating.is_none_or(|rating| coordinates(area, 2, rating, k2.unwrap_or(f64::NAN), &conditions));
            let drop_ok = !has_length || conditions.voltage_drop(area, 2).is_some_and(|drop| drop <= limits.target);
            return carries && protected && drop_ok;
        })
    };

    if parallel_needed {
        match parallel_choice {
            Some(area) => {
                suggested = Some(area);
                minimum_size = Some(area);
                parallel = 2;
                flags.push("parallel-fault-not-covered".to_string());
            }
            None => {
                let mut result = CircuitSizing::without_size(SizingStatus::Conflict, "no-size", assumptions);
                result.per_test = per_test;
                result.flags = flags;
                result.options.push("Split the load, shorten the route, or choose a cooler installation.".to_string());
                return result;
            }
        }
    }

    // The vehicle's own wiring belongs to its body builder guide. The figures are information only.
    if input.is_vehicle_side {
        let mut result = CircuitSizing::without_size(SizingStatus::NoSuggestion, "vehicle-side", assumptions);
        result.flags = flags;
        result.flags.push("vehicle-side-refer-to-oem".to_string());
        if let Some(area) = suggested {
            result.alternatives.push(SizingAlternative {
                label: "information-only".to_string(),
                size: SquareMillimetres(area),
                parallel,
                fuse: fuse.map(|(_, rating)| Amps(rating)),
                tests_failed: Vec::new(),
                voltage_drop: conditions.voltage_drop(area, parallel).map(Volts),
            });
        }
        result.per_test = per_test;
        return result;
    }

    // STEP 7: terminal
    let mut is_target_capped = false;
    if let (Some(terminal), Some(needed), Some(sug)) = (input.device.terminal_max, minimum_size, suggested) {
        if needed > terminal + 1e-9 && parallel == 1 {
            if input.device.allows_parallel {
                if let Some(area) = parallel_choice.filter(|area| *area <= terminal + 1e-9) {
                    suggested = Some(area);
                    minimum_size = Some(area);
                    parallel = 2;
                    flags.push("parallel-fault-not-covered".to_string());
                } else {
                    return conflict_terminal(&conditions, per_test, flags, assumptions, ib, fuse, k2, terminal);
                }
            } else {
                return conflict_terminal(&conditions, per_test, flags, assumptions, ib, fuse, k2, terminal);
            }
        } else if sug > terminal + 1e-9 {
            suggested = Some(terminal);
            is_target_capped = true;
            flags.push("target-not-met".to_string());
        }
    }
    let (Some(suggested_area), Some(minimum_area)) = (suggested, minimum_size) else {
        return CircuitSizing::without_size(SizingStatus::NoSuggestion, "current-needed", assumptions);
    };

    let deciding: Vec<SizingTest> = if parallel > 1 {
        vec![if t1.is_none() { SizingTest::Current } else { SizingTest::Coordination }]
    } else {
        suggest_tests.iter().filter(|(test, size)| size.is_some_and(|size| same(size, suggested_area)) && !(is_target_capped && *test == SizingTest::VoltageDropTarget)).map(|(test, _)| *test).collect()
    };

    // STEP 8: raise towards the maker's value, as far as the chosen cable still coordinates
    let mut final_rating = fuse.map(|(_, rating)| rating);
    if let (Some((family, rating)), Some(value)) = (fuse, input.device.fuse_value) {
        if value > rating {
            let raised = family.steps.iter().copied().filter(|step| *step <= value + 1e-9 && *step >= rating).filter(|step| coordinates(suggested_area, parallel, *step, k2.unwrap_or(f64::NAN), &conditions) && !family.is_short_circuit_only(*step)).fold(rating, f64::max);
            final_rating = Some(raised);
        }
        if final_rating.is_some_and(|rating| rating < value - 1e-9) {
            flags.push("below-maker-value".to_string());
        }
    }

    let final_contacts = base_contacts + fuse.and_then(|(family, _)| final_rating.and_then(|rating| family.rating_data(rating).cold_resistance)).unwrap_or(0.0);
    let final_conditions = Conditions { contacts: final_contacts, ..conditions.clone() };

    // The maker's fuse and cable as a pair, tried on the same tests
    if let (Some((maker_fuse, maker_area, maker_parallel)), Some(k2)) = (input.device.maker_pair, k2) {
        let mut failed = Vec::new();
        if !final_conditions.iz(maker_area, maker_parallel).is_some_and(|iz| iz >= ib) {
            failed.push(SizingTest::Current);
        }
        if !coordinates(maker_area, maker_parallel, maker_fuse, k2, &final_conditions) {
            failed.push(SizingTest::Coordination);
        }
        if !failed.is_empty() {
            flags.push("maker-pair-fails-coordination".to_string());
            alternatives.push(SizingAlternative {
                label: "maker-pair".to_string(),
                size: SquareMillimetres(maker_area),
                parallel: maker_parallel,
                fuse: Some(Amps(maker_fuse)),
                tests_failed: failed,
                voltage_drop: final_conditions.voltage_drop(maker_area, maker_parallel).map(Volts),
            });
        }
    }

    if suggested_area > max_single + 1e-9 && parallel == 1 {
        if let Some(area) = parallel_choice {
            flags.push("parallel-fault-not-covered".to_string());
            alternatives.push(SizingAlternative {
                label: "two-conductors".to_string(),
                size: SquareMillimetres(area),
                parallel: 2,
                fuse: final_rating.map(Amps),
                tests_failed: Vec::new(),
                voltage_drop: final_conditions.voltage_drop(area, 2).map(Volts),
            });
        }
    }

    // Without the unverified PV factor the current alone would allow less
    if let Some(without) = ib_without_factor {
        if let Some(area) = conditions.smallest(|area| conditions.iz(area, 1).is_some_and(|iz| iz >= without)) {
            if area < suggested_area {
                alternatives.push(SizingAlternative {
                    label: "without-isc-factor".to_string(),
                    size: SquareMillimetres(area),
                    parallel: 1,
                    fuse: None,
                    tests_failed: Vec::new(),
                    voltage_drop: final_conditions.voltage_drop(area, 1).map(Volts),
                });
            }
        }
    }

    // A maker's rating is shown beside the table's. The stricter still decides `suggested`.
    for (area, amps) in &cable.maker_ratings {
        let Some(iz) = final_conditions.iz_from_base(*amps, 1) else {
            continue;
        };
        let carries = iz >= ib;
        let protected = final_rating.is_none_or(|rating| rating <= iz && k2.unwrap_or(f64::NAN) * rating <= COORDINATION * iz);
        if carries && protected && *area < suggested_area {
            alternatives.push(SizingAlternative {
                label: "maker-rating".to_string(),
                size: SquareMillimetres(*area),
                parallel: 1,
                fuse: final_rating.map(Amps),
                tests_failed: Vec::new(),
                voltage_drop: final_conditions.voltage_drop(*area, 1).map(Volts),
            });
        }
    }

    // The flags that say why a fuse is there, or what doesn't count as one
    if input.device.has_internal_fuse {
        flags.push("internal-fuse-not-counted".to_string());
    }
    if let (Some(limit), Some(iz)) = (input.source_limit, final_conditions.iz(suggested_area, parallel)) {
        if limit > iz {
            flags.push("fuse-needed-because-source-can-exceed-iz".to_string());
        }
    }
    if suggested_area <= 0.75 + 1e-9 && !installation.is_sheathed() {
        flags.push("thin-cable-outside-sheath".to_string());
    }
    if class == CircuitClass::Ac {
        flags.push("second-hand-721-cord-rule".to_string());
    }
    if fuse.is_some_and(|(family, _)| family.id == "class-t") && (input.i_peak.is_some() || class == CircuitClass::DcdcInput) {
        flags.push("fast-fuse-inrush-unverified".to_string());
    }
    if let (Some((family, _)), Some(_)) = (fuse, input.strings) {
        if family.id == "class-t" {
            flags.push("cascade-not-tested".to_string());
        }
    }

    // STEP 9: pair checks
    let interrupt = match (fuse, input.isc) {
        (None, _) => CheckAnswer::NotApplicable,
        (Some(_), None) => CheckAnswer::NotVerified,
        (Some((family, _)), Some(isc)) => match family.interrupt_at(max_voltage) {
            Some(rating) if rating >= isc => CheckAnswer::Met,
            Some(_) => CheckAnswer::NotMet,
            None => CheckAnswer::NotVerified,
        },
    };
    let mut guidance = Vec::new();
    // A suggestion may use a family's figures, and says whose they are
    if let Some((family, rating)) = fuse.filter(|(family, rating)| family.k2.is_some() || family.m5_at(*rating).is_some() || family.rating_data(*rating).i2t.is_some()) {
        let _ = rating;
        guidance.push(format!("The fuse figures here are typical for {}, from {}. A part stating its own replaces them.", family.name, family.source.as_deref().unwrap_or("this family's table")));
    }
    if input.is_lithium && input.isc.is_none() {
        if let Some((family, _)) = fuse {
            if let Some(rating) = family.interrupt_at(max_voltage).filter(|_| family.id != "class-t" && family.id != "nh-gg") {
                guidance.push(format!("{} at {rating:.0} A may be below the bank's fault current, which isn't published. Consider Class T or NH for the first fuse on the bank.", family.name));
            }
        }
    }
    let fuse_voltage_ok = fuse.is_none_or(|(family, _)| family.max_voltage.is_some_and(|limit| limit >= max_voltage));
    let cable_voltage_known = cable.rated_voltage.is_some() || cable.nominal_limit.is_some();
    let cable_voltage_ok = cable.rated_voltage.is_none_or(|limit| limit >= max_voltage) && cable.nominal_limit.is_none_or(|limit| limit >= nominal);
    let voltage = match (fuse_voltage_ok && cable_voltage_ok, cable_voltage_known) {
        (false, _) => CheckAnswer::NotMet,
        (true, true) => CheckAnswer::Met,
        (true, false) => CheckAnswer::NotVerified,
    };
    let temperature = match input.device.required_insulation {
        Some(required) if cable.max_temperature.is_some_and(|value| value < required) => CheckAnswer::NotMet,
        Some(_) if cable.max_temperature.is_none() => CheckAnswer::NotVerified,
        _ => CheckAnswer::Met,
    };
    let surge = if input.i_peak.is_some() { CheckAnswer::NotVerified } else { CheckAnswer::NotApplicable };
    let main_cable = match input.strings {
        Some((strings, main_area)) => {
            if suggested_area * f64::from(strings) <= main_area + 1e-9 {
                CheckAnswer::Met
            } else {
                CheckAnswer::NotMet
            }
        }
        None => CheckAnswer::NotApplicable,
    };

    let values = SizingValues {
        ib: Amps(ib),
        ivd: Amps(ivd),
        iz: final_conditions.iz(suggested_area, parallel).map(Amps),
        f_t: Ratio(f_t),
        f_g: Ratio(f_g),
        voltage_drop: final_conditions.voltage_drop(suggested_area, parallel).map(Volts),
        voltage_drop_percent: final_conditions.voltage_drop(suggested_area, parallel).map(|drop| Percent(drop / nominal * 100.0)),
        conductor_temperature: final_conditions.conductor_temperature(suggested_area, parallel).map(Celsius),
        voltage_drop_at_minimum_size: final_conditions.voltage_drop(minimum_area, parallel).map(Volts),
        i_peak: input.i_peak.map(Amps),
    };

    let status = if !has_length {
        SizingStatus::NotVerified
    } else if assumptions.is_empty() {
        SizingStatus::SuggestedVerifiedTestsOnly
    } else {
        SizingStatus::SuggestedWithAssumptions
    };

    return CircuitSizing {
        status,
        reason: None,
        suggested: Some(SquareMillimetres(suggested_area)),
        minimum_size: Some(SquareMillimetres(minimum_area)),
        parallel,
        fuse: fuse.map(|(family, _)| FuseChoice {
            family: family.id.clone(),
            family_name: family.name.clone(),
            rating: Amps(final_rating.unwrap_or(f64::NAN)),
            is_short_circuit_only: final_rating.is_some_and(|rating| family.is_short_circuit_only(rating)),
        }),
        deciding,
        per_test,
        values: Some(values),
        statuses: Some(SizingStatuses { interrupt, voltage, temperature, surge, main_cable }),
        assumptions,
        alternatives,
        flags,
        options: Vec::new(),
        guidance,
        notice: NOTICE.to_string(),
    };
}

/// A protection test wants more than the terminal takes, so no size is suggested. Says which change would clear it.
#[allow(clippy::too_many_arguments)]
fn conflict_terminal(conditions: &Conditions, per_test: Vec<TestSize>, flags: Vec<String>, assumptions: Vec<Assumption>, ib: f64, fuse: Option<(&FuseFamily, f64)>, k2: Option<f64>, terminal: f64) -> CircuitSizing {
    let mut result = CircuitSizing::without_size(SizingStatus::Conflict, "terminal", assumptions);
    result.per_test = per_test;
    result.flags = flags;
    let clears = |candidate: &Conditions| -> bool {
        let Some(iz) = candidate.iz(terminal, 1) else {
            return false;
        };
        let protected = fuse.is_none_or(|(_, rating)| rating <= iz && k2.unwrap_or(f64::NAN) * rating <= COORDINATION * iz);
        return iz >= ib && protected;
    };
    for installation in [Installation::OnSurface, Installation::FreeAir] {
        if installation != conditions.installation && clears(&Conditions { installation, ..conditions.clone() }) {
            let name = if installation == Installation::OnSurface { "on a surface" } else { "in free air" };
            result.options.push(format!("Route it {name}."));
        }
    }
    if conditions.max_temperature < 90.0 && clears(&Conditions { max_temperature: 90.0, ..conditions.clone() }) {
        result.options.push("Use a 90 °C cable.".to_string());
    }
    if let Some((family, rating)) = fuse {
        let below = family.steps.iter().copied().rfind(|step| *step < rating && *step >= ib);
        if let Some(step) = below {
            result.options.push(format!("Use a smaller fuse, {step:.0} A, which is still above the current."));
        }
    }
    return result;
}
