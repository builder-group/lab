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
        for port in &part.definition.ports {
            collect(&port.facts, Some(id), None);
        }
        if let Some(material) = &part.definition.material {
            collect(&material.facts, Some(id), None);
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
    for (id, part) in &project.parts {
        let Some(body) = &part.definition.body else {
            continue;
        };
        for (name, fact) in [("width", &body.width), ("height", &body.height), ("depth", &body.depth)] {
            if let Some(known) = Fact::details(fact).filter(|known| known.by == Some(Actor::Agent)) {
                stated.push(StatedByAgent { part_id: Some(id.clone()), run_id: None, name: name.to_string(), value: FactValue::Number(known.value.0), unit: known.unit.clone() });
            }
        }
    }
    return stated;
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lists_what_an_agent_stated_anywhere_on_a_part() {
        let fact = |value: f64, unit: &str| json!({ "value": value, "unit": unit, "source": null, "by": "agent" });
        let part: crate::part::PartDefinition = serde_json::from_value(json!({
            "id": "p", "name": "P", "brand": null, "model": null, "category": null, "unit": "piece", "art": null, "image": null, "referenceImage": null, "price": null,
            "body": { "width": fact(100.0, "mm"), "height": null, "depth": { "value": 5.0, "unit": "mm", "source": null } },
            "ports": [{ "id": "a", "name": "A", "kind": "k", "x": 0.0, "y": 0.0, "facts": { "bore": fact(8.0, "mm") } }],
            "behaviours": [{ "type": "t", "facts": { "rating": fact(10.0, "A") } }],
            "material": { "kind": "m", "facts": { "area": fact(6.0, "mm2") } },
        }))
        .unwrap();
        let mut project = Project::empty();
        project.parts.insert(PartId::new("p"), serde_json::from_value(json!({ "definition": part, "origin": null, "extraQuantity": 0.0, "purchase": { "status": "needed", "pricePaid": null } })).unwrap());
        let names: Vec<String> = stated_by_agent(&project).into_iter().map(|item| item.name).collect();
        assert_eq!(names, ["rating", "bore", "area", "width"]);
    }
}
