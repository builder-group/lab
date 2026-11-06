//! What an agent stated in this project, read off the facts and lengths that carry it, so the app, the CLI and agents give
//! one answer.

use crate::fact::{Actor, Fact, FactValue, Facts};
use crate::ids::{PartId, RunId};
use crate::project::{LengthStatus, Project};
use serde::{Deserialize, Serialize};
use specta::Type;

/// One value an agent stated. On a part, on a connection, or with neither on the whole project.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StatedByAgent {
    pub part_id: Option<PartId>,
    pub run_id: Option<RunId>,
    /// The fact or condition, or `length` for a connection's confirmed length
    pub name: String,
    pub value: FactValue,
    pub unit: Option<String>,
}

pub fn stated_by_agent(project: &Project) -> Vec<StatedByAgent> {
    let mut stated = Vec::new();
    let mut collect = |facts: &Facts, part_id: Option<&PartId>, run_id: Option<&RunId>| {
        for (name, fact) in facts {
            if let Some(known) = Fact::details(fact).filter(|known| known.by == Some(Actor::Agent)) {
                stated.push(StatedByAgent { part_id: part_id.cloned(), run_id: run_id.cloned(), name: name.clone(), value: known.value.clone(), unit: known.unit.clone() });
            }
        }
    };
    collect(&project.conditions, None, None);
    for (id, part) in &project.parts {
        for behaviour in &part.definition.behaviours {
            collect(&behaviour.facts, Some(id), None);
        }
    }
    for (id, run) in &project.runs {
        if let Some(conditions) = &run.conditions {
            collect(conditions, None, Some(id));
        }
    }
    for (id, run) in &project.runs {
        if let (LengthStatus::Confirmed, Some(Actor::Agent), Some(metres)) = (run.length.status, run.length.by, run.length.metres) {
            stated.push(StatedByAgent { part_id: None, run_id: Some(id.clone()), name: "length".to_string(), value: FactValue::Number(metres.0), unit: Some("m".to_string()) });
        }
    }
    return stated;
}
