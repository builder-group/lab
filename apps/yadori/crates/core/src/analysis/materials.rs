//! The parts list and the roll plan. One run can't be made from leftovers: runs are assigned whole to rolls of their
//! material by first-fit decreasing, so three 6 m runs on 10 m rolls take three rolls.

use super::modules::built_in_finding;
use super::{Finding, Missing, Severity, WorkingValue};
use crate::ids::{PartId, RunId};
use crate::part::{Material, Price, StockUnit};
use crate::project::{LengthStatus, Money, Project, ProjectPart, PurchaseStatus, Run};
use crate::units::{Metres, Quantity};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

const LENGTH_TOLERANCE: f64 = 1e-9;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Materials {
    pub lines: Vec<MaterialLine>,
    pub roll_plans: Vec<RollPlan>,
    /// Runs with no material chosen yet
    pub undecided: UndecidedRuns,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MaterialLine {
    pub part_id: PartId,
    pub name: String,
    pub unit: StockUnit,
    /// Placements across all canvases
    pub placed: u32,
    pub run_count: u32,
    pub rolls: u32,
    #[specta(type = specta_typescript::Number)]
    pub extra_quantity: f64,
    /// In `unit`. A lower bound when `isQuantityComplete` is false.
    #[specta(type = specta_typescript::Number)]
    pub quantity: f64,
    /// False when something this line depends on is unknown
    pub is_quantity_complete: bool,
    /// True when it rests on a drawn length nobody has confirmed
    pub is_estimate: bool,
    pub status: PurchaseStatus,
    pub unit_price: Option<Price>,
    pub price_paid: Option<Money>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RollPlan {
    pub material_id: PartId,
    pub rolls: Vec<PlannedRoll>,
    pub unplanned: Vec<UnplannedRun>,
    pub is_estimate: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlannedRoll {
    pub length: Metres,
    pub used: Metres,
    pub leftover: Metres,
    pub runs: Vec<RollRun>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RollRun {
    pub run_id: RunId,
    /// The run's length plus its extra metres
    pub metres: Metres,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnplannedRun {
    pub run_id: RunId,
    pub reason: UnplannedReason,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum UnplannedReason {
    UnknownLength,
    LongerThanAnyRoll,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UndecidedRuns {
    pub run_ids: Vec<RunId>,
    /// Known metres, a lower bound when `isComplete` is false
    pub metres: Metres,
    pub is_complete: bool,
}

/// What a run takes from a roll, or null when its length is unknown
fn run_demand(run: &Run) -> Option<Metres> {
    return run.length.metres.map(|metres| metres + run.extra_metres);
}

pub fn plan(project: &Project) -> (Materials, Vec<Finding>) {
    let mut findings = Vec::new();
    let mut runs_by_material: BTreeMap<&PartId, Vec<(&RunId, &Run)>> = BTreeMap::new();
    let mut undecided = UndecidedRuns {
        run_ids: Vec::new(),
        metres: Metres::ZERO,
        is_complete: true,
    };

    // One sentence for all of them: it's one thing to do, and the connections are listed on it
    let without_length: Vec<RunId> = project.runs.iter().filter(|(_, run)| run.length.metres.is_none()).map(|(id, _)| id.clone()).collect();
    if !without_length.is_empty() {
        let mut finding = built_in_finding(
            "core.run-length-unknown".to_string(),
            "core.run-length-unknown",
            Severity::NotVerified,
            "A connection has no known length".to_string(),
            "These routes aren't inside a real-size frame and no length was confirmed, so they aren't in the materials plan.".to_string(),
        );
        finding.missing.push(Missing {
            question: "a length isn't confirmed".to_string(),
            reason: "a length isn't confirmed".to_string(), ask: Some("length".to_string()), run_ids: without_length.clone(), placement_ids: Vec::new() });
        finding.run_ids = without_length;
        findings.push(finding);
    }
    for (id, run) in &project.runs {
        match &run.material_id {
            Some(material_id) => runs_by_material.entry(material_id).or_default().push((id, run)),
            None => {
                undecided.run_ids.push(id.clone());
                match run_demand(run) {
                    Some(metres) => undecided.metres = undecided.metres + metres,
                    None => undecided.is_complete = false,
                }
            }
        }
    }

    let mut roll_plans = Vec::new();
    let mut lines = Vec::new();
    for (part_id, part) in &project.parts {
        let runs = runs_by_material.get(part_id).map(Vec::as_slice).unwrap_or(&[]);
        let roll_plan = part.definition.material.as_ref().filter(|material| !material.roll_lengths.is_empty() && !runs.is_empty()).map(|material| plan_rolls(part_id, material, runs, &mut findings));
        lines.push(material_line(project, part_id, part, runs, roll_plan.as_ref()));
        roll_plans.extend(roll_plan);
    }

    return (Materials { lines, roll_plans, undecided }, findings);
}

fn plan_rolls(material_id: &PartId, material: &Material, runs: &[(&RunId, &Run)], findings: &mut Vec<Finding>) -> RollPlan {
    let longest = material.roll_lengths.iter().map(|length| length.get()).fold(0.0, f64::max);
    let mut unplanned = Vec::new();
    let mut demands: Vec<(RunId, f64)> = Vec::new();

    for (id, run) in runs {
        let Some(demand) = run_demand(run) else {
            unplanned.push(UnplannedRun {
                run_id: (*id).clone(),
                reason: UnplannedReason::UnknownLength,
            });
            continue;
        };
        if demand.get() > longest + LENGTH_TOLERANCE {
            unplanned.push(UnplannedRun {
                run_id: (*id).clone(),
                reason: UnplannedReason::LongerThanAnyRoll,
            });
            findings.push(longer_than_roll_finding(material_id, id, run, demand, longest));
            continue;
        }
        demands.push(((*id).clone(), demand.get()));
    }

    return RollPlan {
        material_id: material_id.clone(),
        rolls: first_fit_decreasing(demands, &material.roll_lengths),
        unplanned,
        is_estimate: runs.iter().any(|(_, run)| run.length.status == LengthStatus::Drawn),
    };
}

/// A length-based check answers "not verified" until the length is confirmed
fn longer_than_roll_finding(material_id: &PartId, id: &RunId, run: &Run, demand: Metres, longest: f64) -> Finding {
    let is_confirmed = run.length.status == LengthStatus::Confirmed;
    let (severity, title) = if is_confirmed {
        (Severity::Error, "A connection is longer than any roll of its material")
    } else {
        (Severity::NotVerified, "A connection looks longer than any roll of its material")
    };
    let mut finding = built_in_finding(
        format!("core.run-longer-than-roll:{id}"),
        "core.run-longer-than-roll",
        severity,
        title.to_string(),
        format!("It needs {:.2} m in one piece and the longest roll is {:.2} m. One run can't be made from leftovers.", demand.get(), longest),
    );
    finding.run_ids.push(id.clone());
    finding.working.method = "The run's length and extra metres, compared with the longest roll length.".to_string();
    finding.working.inputs.push(WorkingValue::text("material", material_id.as_str()));
    finding.working.numbers.push(WorkingValue::number("needed", demand.get(), Metres::UNIT));
    finding.working.numbers.push(WorkingValue::number("longest roll", longest, Metres::UNIT));
    return finding;
}

/// Longest runs first, each into the first roll with room, opening the longest roll size when none has room. Afterwards
/// each roll shrinks to the shortest size that still holds it, so the plan never asks for more than it uses.
pub fn first_fit_decreasing(mut demands: Vec<(RunId, f64)>, roll_lengths: &[Metres]) -> Vec<PlannedRoll> {
    let longest = roll_lengths.iter().map(|length| length.get()).fold(0.0, f64::max);
    demands.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let mut rolls: Vec<(f64, Vec<RollRun>)> = Vec::new();
    for (run_id, demand) in demands {
        let run = RollRun { run_id, metres: Metres(demand) };
        match rolls.iter_mut().find(|(used, _)| used + demand <= longest + LENGTH_TOLERANCE) {
            Some((used, runs)) => {
                *used += demand;
                runs.push(run);
            }
            None => rolls.push((demand, vec![run])),
        }
    }

    return rolls
        .into_iter()
        .map(|(used, runs)| {
            let length = roll_lengths.iter().map(|length| length.get()).filter(|length| *length + LENGTH_TOLERANCE >= used).fold(longest, f64::min);
            return PlannedRoll {
                length: Metres(length),
                used: Metres(used),
                leftover: Metres((length - used).max(0.0)),
                runs,
            };
        })
        .collect();
}

fn material_line(project: &Project, part_id: &PartId, part: &ProjectPart, runs: &[(&RunId, &Run)], roll_plan: Option<&RollPlan>) -> MaterialLine {
    let placed = project.placements.values().filter(|placement| &placement.part_id == part_id).count() as u32;
    let unit = part.definition.unit;
    let rolls = roll_plan.map(|plan| plan.rolls.len() as u32).unwrap_or(0);
    let roll_metres: f64 = roll_plan.map(|plan| plan.rolls.iter().map(|roll| roll.length.get()).sum()).unwrap_or(0.0);
    let has_rolls = part.definition.material.as_ref().is_some_and(|material| !material.roll_lengths.is_empty());
    let known_metres: f64 = runs.iter().filter_map(|(_, run)| run_demand(run)).map(Metres::get).sum();
    let has_unplanned = roll_plan.is_some_and(|plan| !plan.unplanned.is_empty()) || runs.iter().any(|(_, run)| run_demand(run).is_none());

    let (from_use, can_count) = match (unit, has_rolls) {
        (StockUnit::Piece, true) => (rolls as f64 + placed as f64, true),
        (StockUnit::Piece, false) => (runs.len() as f64 + placed as f64, true),
        (StockUnit::M, true) => (roll_metres, placed == 0),
        (StockUnit::M, false) => (known_metres, placed == 0),
        // Area and weight can't be worked out from placements or runs
        (StockUnit::M2 | StockUnit::Kg, _) => (0.0, placed == 0 && runs.is_empty()),
    };

    return MaterialLine {
        part_id: part_id.clone(),
        name: part.definition.name.clone(),
        unit,
        placed,
        run_count: runs.len() as u32,
        rolls,
        extra_quantity: part.extra_quantity,
        quantity: from_use + part.extra_quantity,
        is_quantity_complete: can_count && !has_unplanned,
        is_estimate: runs.iter().any(|(_, run)| run.length.status == LengthStatus::Drawn),
        status: part.purchase.status,
        unit_price: part.definition.price.clone(),
        price_paid: part.purchase.price_paid.clone(),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    fn demands(lengths: &[f64]) -> Vec<(RunId, f64)> {
        return lengths.iter().enumerate().map(|(index, length)| (RunId::new(format!("r{index}")), *length)).collect();
    }

    #[test]
    fn three_six_metre_runs_on_ten_metre_rolls_take_three_rolls() {
        let rolls = first_fit_decreasing(demands(&[6.0, 6.0, 6.0]), &[Metres(10.0)]);
        assert_eq!(rolls.len(), 3);
        assert!(rolls.iter().all(|roll| roll.used == Metres(6.0) && roll.leftover == Metres(4.0)));
    }

    #[test]
    fn short_runs_share_the_leftover_of_a_roll() {
        let rolls = first_fit_decreasing(demands(&[3.0, 6.0, 4.0]), &[Metres(10.0)]);
        assert_eq!(rolls.len(), 2);
        assert_eq!(rolls[0].used, Metres(10.0));
        assert_eq!(rolls[1].used, Metres(3.0));
    }

    #[test]
    fn places_longest_runs_first_for_a_tighter_plan() {
        let rolls = first_fit_decreasing(demands(&[2.0, 2.0, 2.0, 8.0, 3.0, 3.0]), &[Metres(10.0)]);
        assert_eq!(rolls.len(), 2);
    }

    #[test]
    fn shrinks_each_roll_to_the_shortest_size_that_holds_it() {
        let rolls = first_fit_decreasing(demands(&[20.0, 4.0]), &[Metres(5.0), Metres(25.0)]);
        assert_eq!(rolls.len(), 1);
        assert_eq!(rolls[0].length, Metres(25.0));
        let rolls = first_fit_decreasing(demands(&[4.0]), &[Metres(5.0), Metres(25.0)]);
        assert_eq!(rolls[0].length, Metres(5.0));
        assert_eq!(rolls[0].leftover, Metres(1.0));
    }

    #[test]
    fn a_run_exactly_as_long_as_the_roll_fits() {
        let rolls = first_fit_decreasing(demands(&[10.0]), &[Metres(10.0)]);
        assert_eq!(rolls.len(), 1);
        assert_eq!(rolls[0].leftover, Metres(0.0));
    }
}
