//! Fluid analysis. Not implemented yet: it reports that its domains are not verified. To fill it in, write flows,
//! suggestions and findings in `run`, add check types to `check_types`, and add facts to `behaviours`.

use super::modules::{report_not_analysed, AnalysisModule, BehaviourSpec, CheckType, FactSpec, ModuleOutput};
use super::AnalysisContext;
use crate::units::{Litres, LitresPerMinute, Quantity};

pub struct Fluid;
pub static MODULE: Fluid = Fluid;

const fn no_facts(behaviour_type: &'static str) -> BehaviourSpec {
    return BehaviourSpec { behaviour_type, facts: &[] };
}

static BEHAVIOURS: &[BehaviourSpec] = &[
    BehaviourSpec {
        behaviour_type: "pump",
        facts: &[FactSpec { name: "maxFlow", unit: LitresPerMinute::UNIT }],
    },
    BehaviourSpec {
        behaviour_type: "tank",
        facts: &[FactSpec { name: "capacity", unit: Litres::UNIT }],
    },
    no_facts("valve"),
    no_facts("filter"),
    no_facts("outlet"),
    no_facts("boiler"),
    no_facts("manifold"),
    no_facts("fitting"),
];

impl AnalysisModule for Fluid {
    fn id(&self) -> &'static str {
        return "fluid";
    }

    fn check_types(&self) -> &'static [&'static dyn CheckType] {
        return &[];
    }

    fn behaviours(&self) -> &'static [BehaviourSpec] {
        return BEHAVIOURS;
    }

    fn run(&self, cx: &AnalysisContext, output: &mut ModuleOutput) {
        report_not_analysed(self, "Fluid connections are not analysed yet", cx, output);
    }
}
