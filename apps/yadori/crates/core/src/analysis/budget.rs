//! What the parts list costs. Sums are in whole cents so they don't drift, per currency with no conversion, and a total
//! says when it is incomplete rather than treating an unknown price as zero.

use super::materials::{MaterialLine, Materials};
use crate::ids::{CurrencyCode, PartId, RunId};
use crate::part::StockUnit;
use crate::project::{Project, PurchaseStatus};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Budget {
    pub totals: Vec<CurrencyTotal>,
    /// False when any line couldn't be priced
    pub is_complete: bool,
    pub gaps: Vec<BudgetGap>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CurrencyTotal {
    pub currency: CurrencyCode,
    /// Everything with a known price: what was paid where that's known, the catalog price otherwise
    #[specta(type = specta_typescript::Number)]
    pub known: f64,
    /// What was paid for parts marked bought
    #[specta(type = specta_typescript::Number)]
    pub bought: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BudgetGap {
    pub reason: BudgetGapReason,
    pub part_id: Option<PartId>,
    pub run_id: Option<RunId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum BudgetGapReason {
    /// No catalog price and nothing paid
    MissingPrice,
    /// The quantity rests on something unknown, such as a run with no length
    UnknownQuantity,
    /// Priced per piece with several roll lengths, so one price can't say what a roll costs
    AmbiguousRollPrice,
    /// Marked bought with no price paid
    BoughtWithoutPrice,
    /// A run with no material chosen
    UndecidedMaterial,
}

fn to_cents(amount: f64) -> i64 {
    return (amount * 100.0).round() as i64;
}

fn from_cents(cents: i64) -> f64 {
    return cents as f64 / 100.0;
}

pub fn work_out(project: &Project, materials: &Materials) -> Budget {
    let mut known: BTreeMap<CurrencyCode, i64> = BTreeMap::new();
    let mut bought: BTreeMap<CurrencyCode, i64> = BTreeMap::new();
    let mut gaps = Vec::new();

    for line in &materials.lines {
        let has_several_roll_lengths = project.parts.get(&line.part_id).and_then(|part| part.definition.material.as_ref()).is_some_and(|material| material.roll_lengths.len() > 1);
        price_line(line, has_several_roll_lengths, &mut known, &mut bought, &mut gaps);
    }

    for run_id in &materials.undecided.run_ids {
        gaps.push(BudgetGap {
            reason: BudgetGapReason::UndecidedMaterial,
            part_id: None,
            run_id: Some(run_id.clone()),
        });
    }

    let mut currencies: Vec<CurrencyCode> = known.keys().chain(bought.keys()).cloned().collect();
    currencies.sort();
    currencies.dedup();
    let totals = currencies
        .into_iter()
        .map(|currency| CurrencyTotal {
            known: from_cents(known.get(&currency).copied().unwrap_or(0)),
            bought: from_cents(bought.get(&currency).copied().unwrap_or(0)),
            currency,
        })
        .collect();

    return Budget {
        totals,
        is_complete: gaps.is_empty(),
        gaps,
    };
}

fn price_line(line: &MaterialLine, has_several_roll_lengths: bool, known: &mut BTreeMap<CurrencyCode, i64>, bought: &mut BTreeMap<CurrencyCode, i64>, gaps: &mut Vec<BudgetGap>) {
    let mut gap = |reason: BudgetGapReason| {
        gaps.push(BudgetGap {
            reason,
            part_id: Some(line.part_id.clone()),
            run_id: None,
        });
    };

    if !line.is_quantity_complete {
        gap(BudgetGapReason::UnknownQuantity);
    }

    if line.status == PurchaseStatus::Bought && line.price_paid.is_none() {
        gap(BudgetGapReason::BoughtWithoutPrice);
    }

    // What was paid settles the line, whatever the quantity says
    if let Some(paid) = &line.price_paid {
        *known.entry(paid.currency.clone()).or_insert(0) += to_cents(paid.amount);
        if line.status == PurchaseStatus::Bought {
            *bought.entry(paid.currency.clone()).or_insert(0) += to_cents(paid.amount);
        }
        return;
    }

    if line.quantity == 0.0 {
        return;
    }

    let Some(price) = &line.unit_price else {
        gap(BudgetGapReason::MissingPrice);
        return;
    };

    if line.unit == StockUnit::Piece && line.rolls > 0 && has_several_roll_lengths {
        gap(BudgetGapReason::AmbiguousRollPrice);
        return;
    }

    *known.entry(price.currency.clone()).or_insert(0) += (line.quantity * to_cents(price.amount) as f64).round() as i64;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cents_do_not_drift_like_floats() {
        assert_eq!(to_cents(0.1) + to_cents(0.2), to_cents(0.3));
        assert_eq!(from_cents(to_cents(0.1) + to_cents(0.2)), 0.3);
    }
}
