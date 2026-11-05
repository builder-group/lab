//! Electrical analysis. Not implemented yet: it reports that its domains are not verified. To fill it in, write flows,
//! suggestions and findings in `run`, add check types to `check_types`, and add facts to `behaviours`.

use super::modules::{report_not_analysed, AnalysisModule, BehaviourSpec, CheckType, FactSpec, ModuleOutput};
use super::AnalysisContext;
use crate::units::{AmpHours, Amps, Quantity, Volts};

pub struct Electrical;
pub static MODULE: Electrical = Electrical;

const fn no_facts(behaviour_type: &'static str) -> BehaviourSpec {
    return BehaviourSpec { behaviour_type, facts: &[] };
}

static BEHAVIOURS: &[BehaviourSpec] = &[
    BehaviourSpec {
        behaviour_type: "battery",
        facts: &[FactSpec { name: "nominalVoltage", unit: Volts::UNIT }, FactSpec { name: "capacity", unit: AmpHours::UNIT }],
    },
    no_facts("load"),
    BehaviourSpec {
        behaviour_type: "fuse",
        facts: &[FactSpec { name: "rating", unit: Amps::UNIT }],
    },
    no_facts("breaker"),
    no_facts("switch"),
    no_facts("busbar"),
    no_facts("converter"),
    no_facts("inverter-charger"),
    no_facts("solar-panel"),
    no_facts("mppt"),
    no_facts("shunt"),
];

impl AnalysisModule for Electrical {
    fn id(&self) -> &'static str {
        return "electrical";
    }

    fn check_types(&self) -> &'static [&'static dyn CheckType] {
        return &[];
    }

    fn behaviours(&self) -> &'static [BehaviourSpec] {
        return BEHAVIOURS;
    }

    fn run(&self, cx: &AnalysisContext, output: &mut ModuleOutput) {
        report_not_analysed(self, "Electrical connections are not analysed yet", cx, output);
    }
}
