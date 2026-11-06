//! The read tools, over a project from the open app or from a file: one code path, so the answer is the same either way
//! and the CLI shares it. Every list is bounded, so a large project doesn't flood an agent.

use crate::modules::catalog::shape::{part_shape, tidy};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use yadori_core::analysis::{Analysis, Finding, Severity};
use yadori_core::fact::Actor;
use yadori_core::ids::PlacementId;
use yadori_core::project::{Placement, PortRef, Project, Run};
use yadori_core::{analyze, Pack};

pub const NOT_A_SAFETY_STATEMENT: &str = "This is not a statement that the system is safe. Have a qualified person check the installation.";

const DEFAULT_LIMIT: usize = 50;
const MAX_LIMIT: usize = 500;
const DEFAULT_SECTIONS: [&str; 4] = ["project", "selection", "checks", "budget"];
const TOP_FINDINGS: usize = 10;

/// What the read tools work on
#[derive(Debug, Clone)]
pub struct ProjectView {
    pub project: Project,
    /// Null when this is a file and not the open app
    pub app: Option<AppContext>,
    pub file: Option<String>,
}

/// What only the open app knows
#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppContext {
    pub selection: Vec<SelectionRef>,
    pub active_canvas_id: Option<String>,
    pub is_dirty: bool,
    pub can_undo: bool,
    pub can_redo: bool,
    /// What each agent connected to the app calls itself
    pub connected_agents: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct SelectionRef {
    pub kind: String,
    pub id: String,
}

pub fn get_state(view: &ProjectView, packs: &[Pack], arguments: &Value) -> Result<Value, String> {
    let sections = requested_sections(arguments)?;
    let filter = Filter::from_arguments(arguments);
    let analysis = analyze(&view.project, packs);
    let mut reply = Map::new();
    for section in &sections {
        let value = match section.as_str() {
            "project" => project_summary(view),
            "selection" => selection(view, &analysis),
            "checks" => checks_summary(&analysis),
            "budget" => json!(analysis.budget),
            "materials" => json!(analysis.materials),
            "parts" => parts(view, &analysis, &filter),
            "placements" => placements(view, &filter),
            "runs" => runs(view, &filter),
            "joints" => plain_section(&view.project.joints, &filter, |_| None),
            "frames" => plain_section(&view.project.frames, &filter, |frame| Some(frame.canvas_id.to_string())),
            "groups" => plain_section(&view.project.groups, &filter, |_| None),
            "notes" => plain_section(&view.project.notes, &filter, |note| Some(note.canvas_id.to_string())),
            "packs" => json!(packs.iter().map(|pack| json!({ "id": pack.manifest.id, "version": pack.manifest.version, "name": pack.manifest.name, "parts": pack.parts.len() })).collect::<Vec<_>>()),
            other => return Err(format!("There is no section `{other}`")),
        };
        reply.insert(section.clone(), value);
    }
    return Ok(Value::Object(reply));
}

pub fn check(project: &Project, packs: &[Pack], arguments: &Value) -> Value {
    let analysis = analyze(project, packs);
    let severities: Option<Vec<String>> = string_list(arguments, "severity");
    let rule = arguments.get("ruleId").and_then(Value::as_str);
    let placement = arguments.get("placementId").and_then(Value::as_str);
    let run = arguments.get("runId").and_then(Value::as_str);
    let is_dismissed_included = arguments.get("isDismissedIncluded").and_then(Value::as_bool).unwrap_or(true);
    let found: Vec<&Finding> = analysis
        .findings
        .iter()
        .filter(|finding| severities.as_ref().is_none_or(|wanted| wanted.iter().any(|severity| *severity == severity_word(finding.severity))))
        .filter(|finding| rule.is_none_or(|rule| finding.rule_id.as_str() == rule))
        .filter(|finding| placement.is_none_or(|id| finding.placement_ids.iter().any(|candidate| candidate.as_str() == id)))
        .filter(|finding| run.is_none_or(|id| finding.run_ids.iter().any(|candidate| candidate.as_str() == id)))
        .filter(|finding| is_dismissed_included || !finding.is_dismissed)
        .collect();
    let (page, total, next) = page_of(&found, arguments);
    return json!({
        "summary": checks_counts(&analysis),
        "total": total,
        "findings": page,
        "nextOffset": next,
        "statedByAgent": analysis.stated_by_agent,
        "notice": NOT_A_SAFETY_STATEMENT,
    });
}

pub fn suggest(project: &Project, packs: &[Pack], arguments: &Value) -> Value {
    let analysis = analyze(project, packs);
    let kind = arguments.get("kind").and_then(Value::as_str);
    let run = arguments.get("runId").and_then(Value::as_str);
    let placement = arguments.get("placementId").and_then(Value::as_str);
    let found: Vec<_> = analysis
        .suggestions
        .iter()
        .filter(|suggestion| kind.is_none_or(|kind| suggestion.kind == kind))
        .filter(|suggestion| run.is_none_or(|id| suggestion.run_id.as_ref().is_some_and(|candidate| candidate.as_str() == id)))
        .filter(|suggestion| placement.is_none_or(|id| suggestion.placement_id.as_ref().is_some_and(|candidate| candidate.as_str() == id)))
        .collect();
    let (page, total, next) = page_of(&found, arguments);
    return json!({ "total": total, "suggestions": page, "nextOffset": next, "notice": NOT_A_SAFETY_STATEMENT });
}

pub fn simulate(project: &Project, packs: &[Pack], arguments: &Value) -> Result<Value, String> {
    let mut trial = project.clone();
    let on = string_list(arguments, "on").unwrap_or_default();
    let off = string_list(arguments, "off").unwrap_or_default();
    for id in on.iter().chain(off.iter()) {
        if !trial.placements.contains_key(&PlacementId::new(id.as_str())) {
            let known: Vec<String> = trial.placements.keys().take(20).map(ToString::to_string).collect();
            return Err(format!("There is no placement `{id}`. Placements: {}", known.join(", ")));
        }
    }
    if arguments.get("isAllOn").and_then(Value::as_bool).unwrap_or(false) {
        trial.scenario.on = trial.placements.keys().cloned().collect();
    }
    trial.scenario.on.extend(on.iter().map(|id| PlacementId::new(id.as_str())));
    for id in &off {
        trial.scenario.on.remove(&PlacementId::new(id.as_str()));
    }

    let analysis = analyze(&trial, packs);
    let run_ids = string_list(arguments, "runIds");
    let readings: Vec<_> = analysis.flows.runs.iter().filter(|reading| run_ids.as_ref().is_none_or(|wanted| wanted.iter().any(|id| id == reading.run_id.as_str()))).collect();
    let (page, total, next) = page_of(&readings, arguments);
    let is_trial = trial.scenario.on != project.scenario.on;
    return Ok(json!({
        "scenario": { "on": trial.scenario.on, "isTrial": is_trial },
        "runs": { "total": total, "readings": page, "nextOffset": next },
        "ports": analysis.flows.ports.iter().take(limit_of(arguments)).collect::<Vec<_>>(),
        "devices": analysis.flows.devices,
        "checks": checks_counts(&analysis),
        "notice": NOT_A_SAFETY_STATEMENT,
    }));
}

fn requested_sections(arguments: &Value) -> Result<Vec<String>, String> {
    let Some(include) = arguments.get("include") else {
        return Ok(DEFAULT_SECTIONS.iter().map(ToString::to_string).collect());
    };
    let Some(items) = include.as_array() else {
        return Err("`include` must be a list of section names".to_string());
    };
    return items.iter().map(|item| item.as_str().map(str::to_string).ok_or_else(|| "`include` must be a list of section names".to_string())).collect();
}

fn string_list(arguments: &Value, key: &str) -> Option<Vec<String>> {
    return arguments.get(key)?.as_array().map(|items| items.iter().filter_map(|item| item.as_str().map(str::to_string)).collect());
}

fn limit_of(arguments: &Value) -> usize {
    return arguments.get("limit").and_then(Value::as_u64).map_or(DEFAULT_LIMIT, |limit| limit as usize).clamp(1, MAX_LIMIT);
}

fn page_of<'a, T>(items: &'a [T], arguments: &Value) -> (Vec<&'a T>, usize, Option<usize>) {
    let offset = arguments.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize;
    let limit = limit_of(arguments);
    let page = items.iter().skip(offset).take(limit).collect();
    let next = offset + limit;
    return (page, items.len(), (next < items.len()).then_some(next));
}

fn severity_word(severity: Severity) -> String {
    return serde_json::to_value(severity).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default();
}

struct Filter<'a> {
    arguments: &'a Value,
    canvas: Option<&'a str>,
    ids: Option<Vec<String>>,
    words: Vec<String>,
    is_detailed: bool,
}

impl<'a> Filter<'a> {
    fn from_arguments(arguments: &'a Value) -> Self {
        return Self {
            arguments,
            canvas: arguments.get("canvasId").and_then(Value::as_str),
            ids: string_list(arguments, "ids"),
            words: arguments.get("query").and_then(Value::as_str).unwrap_or_default().split_whitespace().map(str::to_lowercase).collect(),
            is_detailed: arguments.get("detail").and_then(Value::as_bool).unwrap_or(false),
        };
    }

    fn keeps(&self, id: &str, canvas: Option<&str>, text: &str) -> bool {
        if self.ids.as_ref().is_some_and(|ids| !ids.iter().any(|wanted| wanted == id)) {
            return false;
        }
        if self.canvas.is_some() && canvas.is_some() && self.canvas != canvas {
            return false;
        }
        let haystack = format!("{id} {text}").to_lowercase();
        return self.words.iter().all(|word| haystack.contains(word));
    }

    fn section(&self, items: Vec<Value>) -> Value {
        let (page, total, next) = page_of(&items, self.arguments);
        return json!({ "total": total, "items": page, "nextOffset": next });
    }
}

fn project_summary(view: &ProjectView) -> Value {
    let project = &view.project;
    let canvases: Vec<Value> = project
        .canvases
        .iter()
        .map(|canvas| {
            let placed = project.placements.values().filter(|placement| placement.canvas_id == canvas.id).count();
            let runs = project.runs.values().filter(|run| run.canvas_id == canvas.id).count();
            return json!({ "id": canvas.id, "name": canvas.name, "kind": canvas.kind, "placed": placed, "runs": runs });
        })
        .collect();
    let mut summary = json!({
        "canvases": canvases,
        "counts": {
            "parts": project.parts.len(),
            "placements": project.placements.len(),
            "runs": project.runs.len(),
            "joints": project.joints.len(),
            "frames": project.frames.len(),
            "groups": project.groups.len(),
            "notes": project.notes.len(),
        },
        "scenarioOn": project.scenario.on.len(),
    });
    match &view.app {
        Some(app) => {
            summary["source"] = json!("open app");
            summary["activeCanvasId"] = json!(app.active_canvas_id);
            summary["isDirty"] = json!(app.is_dirty);
            summary["canUndo"] = json!(app.can_undo);
            summary["canRedo"] = json!(app.can_redo);
            summary["connectedAgents"] = json!(app.connected_agents);
            summary["file"] = json!(view.file);
        }
        None => {
            summary["source"] = json!("file");
            summary["file"] = json!(view.file);
        }
    }
    return summary;
}

/// Each selected thing resolved, so "this" needs no second call
fn selection(view: &ProjectView, analysis: &Analysis) -> Value {
    let Some(app) = &view.app else {
        return json!({ "items": [], "note": "A file has no selection. Open it in the app for one." });
    };
    let items: Vec<Value> = app.selection.iter().map(|item| resolve_selected(view, analysis, item)).collect();
    return json!({ "items": items });
}

fn resolve_selected(view: &ProjectView, analysis: &Analysis, item: &SelectionRef) -> Value {
    let project = &view.project;
    let unresolved = json!({ "kind": item.kind, "id": item.id });
    return match item.kind.as_str() {
        "placement" => project.placements.get(&PlacementId::new(item.id.as_str())).map_or(unresolved, |placement| {
            let mut value = placement_entry(project, &item.id, placement);
            value["kind"] = json!("placement");
            value["checks"] = json!(findings_about(analysis, |finding| finding.placement_ids.iter().any(|id| id.as_str() == item.id)));
            return value;
        }),
        "run" => project.runs.get(&yadori_core::ids::RunId::new(item.id.as_str())).map_or(unresolved, |run| {
            let mut value = run_entry(project, &item.id, run);
            value["kind"] = json!("run");
            value["checks"] = json!(findings_about(analysis, |finding| finding.run_ids.iter().any(|id| id.as_str() == item.id)));
            value["suggestions"] = json!(analysis.suggestions.iter().filter(|suggestion| suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == item.id)).collect::<Vec<_>>());
            return value;
        }),
        "part" => project.parts.get(&yadori_core::ids::PartId::new(item.id.as_str())).map_or(unresolved, |part| json!({ "kind": "part", "id": item.id, "name": part.definition.name, "status": part.purchase.status, "origin": part.origin })),
        "frame" => project.frames.get(&yadori_core::ids::FrameId::new(item.id.as_str())).map_or(unresolved, |frame| json!({ "kind": "frame", "id": item.id, "frame": frame })),
        "note" => project.notes.get(&yadori_core::ids::NoteId::new(item.id.as_str())).map_or(unresolved, |note| json!({ "kind": "note", "id": item.id, "note": note })),
        "joint" => project.joints.get(&yadori_core::ids::JointId::new(item.id.as_str())).map_or(unresolved, |joint| json!({ "kind": "joint", "id": item.id, "joint": joint })),
        _ => unresolved,
    };
}

fn findings_about(analysis: &Analysis, is_about: impl Fn(&Finding) -> bool) -> Vec<Value> {
    return analysis.findings.iter().filter(|finding| is_about(finding)).map(finding_line).collect();
}

fn finding_line(finding: &Finding) -> Value {
    return json!({
        "ruleId": finding.rule_id,
        "instanceKey": finding.instance_key,
        "severity": finding.severity,
        "title": finding.title,
        "placementIds": finding.placement_ids,
        "runIds": finding.run_ids,
        "isDismissed": finding.is_dismissed,
        "dismissal": finding.dismissal,
    });
}

fn checks_counts(analysis: &Analysis) -> Value {
    let open = |severity: Severity| analysis.findings.iter().filter(|finding| finding.severity == severity && !finding.is_dismissed).count();
    return json!({
        "error": open(Severity::Error),
        "warning": open(Severity::Warning),
        "notVerified": open(Severity::NotVerified),
        "info": open(Severity::Info),
        "dismissed": analysis.findings.iter().filter(|finding| finding.is_dismissed).count(),
        "dismissedByAgent": analysis.findings.iter().filter(|finding| finding.is_dismissed && finding.dismissal.as_ref().is_some_and(|dismissal| dismissal.by == Actor::Agent)).count(),
        "proposedDismissals": analysis.findings.iter().filter(|finding| !finding.is_dismissed && finding.dismissal.is_some()).count(),
        "statedByAgent": analysis.stated_by_agent.len(),
    });
}

fn checks_summary(analysis: &Analysis) -> Value {
    let open: Vec<&Finding> = analysis.findings.iter().filter(|finding| !finding.is_dismissed).collect();
    return json!({
        "counts": checks_counts(analysis),
        "top": open.iter().take(TOP_FINDINGS).map(|finding| finding_line(finding)).collect::<Vec<_>>(),
        "more": open.len().saturating_sub(TOP_FINDINGS),
        "notice": NOT_A_SAFETY_STATEMENT,
    });
}

fn parts(view: &ProjectView, analysis: &Analysis, filter: &Filter) -> Value {
    let items = view
        .project
        .parts
        .iter()
        .filter(|(id, part)| filter.keeps(id.as_str(), None, &format!("{} {} {}", part.definition.name, part.definition.brand.as_deref().unwrap_or_default(), part.definition.model.as_deref().unwrap_or_default())))
        .map(|(id, part)| {
            let placed = view.project.placements.values().filter(|placement| &placement.part_id == id).count();
            let mut value = json!({
                "id": id,
                "name": part.definition.name,
                "brand": part.definition.brand,
                "model": part.definition.model,
                "category": part.definition.category,
                "unit": part.definition.unit,
                "look": analysis.looks.get(id),
                "placed": placed,
                "extraQuantity": part.extra_quantity,
                "status": part.purchase.status,
                "pricePaid": part.purchase.price_paid,
                "price": part.definition.price,
                "origin": part.origin,
            });
            if filter.is_detailed {
                value["definition"] = json!(part.definition);
            }
            return value;
        })
        .collect();
    return filter.section(items);
}

fn placements(view: &ProjectView, filter: &Filter) -> Value {
    let project = &view.project;
    let items = project
        .placements
        .iter()
        .filter(|(id, placement)| {
            let part_name = project.parts.get(&placement.part_id).map_or("", |part| part.definition.name.as_str());
            return filter.keeps(id.as_str(), Some(placement.canvas_id.as_str()), &format!("{part_name} {} {}", placement.part_id, placement.label.as_deref().unwrap_or_default()));
        })
        .map(|(id, placement)| placement_entry(project, id.as_str(), placement))
        .collect();
    return filter.section(items);
}

fn placement_entry(project: &Project, id: &str, placement: &Placement) -> Value {
    let definition = project.parts.get(&placement.part_id).map(|part| &part.definition);
    let shape = definition.map(|definition| part_shape(definition, definition.art_svg.as_deref()));
    let rotation = u32::from(placement.rotation);
    let ports: Vec<Value> = definition
        .map(|definition| {
            return definition
                .ports
                .iter()
                .map(|port| {
                    let reference = PortRef {
                        placement_id: PlacementId::new(id),
                        port_id: port.id.clone(),
                    };
                    let mut entry = json!({ "id": port.id, "name": port.name, "kind": port.kind, "connectedTo": connections_of(project, &reference) });
                    let placed = shape.as_ref().and_then(|shape| shape.ports.iter().find(|candidate| candidate.id == port.id.as_str()).map(|candidate| shape.turned_port(candidate, rotation)));
                    if let Some((x, y, side)) = placed {
                        entry["x"] = json!(tidy(placement.x.0 + x));
                        entry["y"] = json!(tidy(placement.y.0 + y));
                        entry["side"] = json!(side);
                    }
                    return entry;
                })
                .collect();
        })
        .unwrap_or_default();
    let box_ = shape.as_ref().map(|shape| {
        let (width, height) = shape.turned_size(rotation);
        return json!({ "x": placement.x.0, "y": placement.y.0, "width": tidy(width), "height": tidy(height), "isTrueScale": shape.is_true_scale });
    });
    return json!({
        "box": box_,
        "id": id,
        "partId": placement.part_id,
        "name": definition.map(|definition| definition.name.as_str()),
        "canvasId": placement.canvas_id,
        "x": placement.x,
        "y": placement.y,
        "rotation": placement.rotation,
        "label": placement.label,
        "frameId": placement.frame_id,
        "groupId": placement.group_id,
        "ports": ports,
    });
}

fn connections_of(project: &Project, port: &PortRef) -> Vec<Value> {
    let mut found = Vec::new();
    for (id, run) in &project.runs {
        for conductor in &run.conductors {
            if &conductor.a == port {
                found.push(json!({ "run": id, "port": conductor.b }));
            } else if &conductor.b == port {
                found.push(json!({ "run": id, "port": conductor.a }));
            }
        }
    }
    for (id, joint) in &project.joints {
        if &joint.a == port {
            found.push(json!({ "joint": id, "port": joint.b }));
        } else if &joint.b == port {
            found.push(json!({ "joint": id, "port": joint.a }));
        }
    }
    return found;
}

fn runs(view: &ProjectView, filter: &Filter) -> Value {
    let project = &view.project;
    let items = project.runs.iter().filter(|(id, run)| filter.keeps(id.as_str(), Some(run.canvas_id.as_str()), run.material_id.as_ref().map_or("", |material| material.as_str()))).map(|(id, run)| {
        let mut entry = run_entry(project, id.as_str(), run);
        if filter.is_detailed {
            entry["route"] = json!(run.route);
        }
        return entry;
    }).collect();
    return filter.section(items);
}

fn run_entry(project: &Project, id: &str, run: &Run) -> Value {
    let material = run.material_id.as_ref().and_then(|material| project.parts.get(material)).map(|part| part.definition.name.as_str());
    return json!({
        "id": id,
        "canvasId": run.canvas_id,
        "materialId": run.material_id,
        "material": material,
        "length": run.length,
        "extraMetres": run.extra_metres,
        "conductors": run.conductors,
        "bends": run.route.len(),
        "conditions": run.conditions,
    });
}

fn plain_section<K: std::fmt::Display, T: serde::Serialize>(entries: &std::collections::BTreeMap<K, T>, filter: &Filter, canvas: impl Fn(&T) -> Option<String>) -> Value {
    let items = entries
        .iter()
        .filter(|(id, entry)| {
            let text = serde_json::to_string(entry).unwrap_or_default();
            return filter.keeps(&id.to_string(), canvas(entry).as_deref(), &text);
        })
        .map(|(id, entry)| {
            let mut value = json!(entry);
            value["id"] = json!(id.to_string());
            return value;
        })
        .collect();
    return filter.section(items);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use yadori_core::parse_project;

    fn sample() -> Project {
        let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures/example-van.yadori");
        return parse_project(&std::fs::read_to_string(file).unwrap()).unwrap();
    }

    fn file_view() -> ProjectView {
        return ProjectView { project: sample(), app: None, file: Some("van.yadori".to_string()) };
    }

    fn app_view(selection: Vec<SelectionRef>) -> ProjectView {
        return ProjectView {
            project: sample(),
            app: Some(AppContext {
                selection,
                active_canvas_id: Some("canvas-1".to_string()),
                is_dirty: true,
                can_undo: true,
                can_redo: false,
                connected_agents: vec!["claude-code".to_string()],
            }),
            file: None,
        };
    }

    #[test]
    fn get_state_defaults_to_a_short_answer() {
        let state = get_state(&file_view(), &[], &json!({})).unwrap();
        let keys: Vec<&String> = state.as_object().unwrap().keys().collect();
        assert_eq!(keys, ["budget", "checks", "project", "selection"]);
        assert_eq!(state["project"]["source"], "file");
        assert!(state["project"]["counts"]["parts"].as_u64().unwrap() > 0);
        assert!(state["checks"]["notice"].as_str().unwrap().contains("not a statement"));
    }

    #[test]
    fn get_state_refuses_a_section_it_doesnt_have() {
        assert!(get_state(&file_view(), &[], &json!({ "include": ["nope"] })).unwrap_err().contains("nope"));
        assert!(get_state(&file_view(), &[], &json!({ "include": "parts" })).is_err());
    }

    #[test]
    fn sections_are_bounded_and_page() {
        let view = file_view();
        let total = view.project.placements.len();
        let first = get_state(&view, &[], &json!({ "include": ["placements"], "limit": 1 })).unwrap();
        assert_eq!(first["placements"]["total"], total);
        assert_eq!(first["placements"]["items"].as_array().unwrap().len(), 1);
        if total > 1 {
            assert_eq!(first["placements"]["nextOffset"], 1);
        }
    }

    #[test]
    fn get_state_filters_by_id_and_words() {
        let view = file_view();
        let id = view.project.placements.keys().next().unwrap().to_string();
        let found = get_state(&view, &[], &json!({ "include": ["placements"], "ids": [id] })).unwrap();
        assert_eq!(found["placements"]["total"], 1);
        assert_eq!(found["placements"]["items"][0]["id"], id);
        assert!(found["placements"]["items"][0]["ports"].is_array());
        assert!(found["placements"]["items"][0]["box"]["width"].is_number());
        let none = get_state(&view, &[], &json!({ "include": ["placements"], "query": "wormhole" })).unwrap();
        assert_eq!(none["placements"]["total"], 0);
        let other_canvas = get_state(&view, &[], &json!({ "include": ["placements"], "canvasId": "nope" })).unwrap();
        assert_eq!(other_canvas["placements"]["total"], 0);
    }

    #[test]
    fn a_placements_ports_say_where_they_are_on_the_canvas() {
        let view = file_view();
        let state = get_state(&view, &[], &json!({ "include": ["placements"], "limit": 500 })).unwrap();
        let items = state["placements"]["items"].as_array().unwrap();
        let (entry, port) = items.iter().find_map(|item| item["ports"].as_array().unwrap().first().map(|port| (item, port))).unwrap();
        let reach = |key: &str, size: &str| port[key].as_f64().unwrap() - entry[key].as_f64().unwrap() <= entry["box"][size].as_f64().unwrap() + 0.01;
        assert!(reach("x", "width") && reach("y", "height"));
        assert!(port["side"].is_string());
    }

    #[test]
    fn a_route_shows_only_when_asked_for_in_detail() {
        let view = file_view();
        let short = get_state(&view, &[], &json!({ "include": ["runs"] })).unwrap();
        assert!(short["runs"]["items"][0].get("route").is_none());
        let long = get_state(&view, &[], &json!({ "include": ["runs"], "detail": true })).unwrap();
        assert!(long["runs"]["items"][0]["route"].is_array());
    }

    #[test]
    fn parts_show_their_definition_only_when_asked() {
        let view = file_view();
        let short = get_state(&view, &[], &json!({ "include": ["parts"] })).unwrap();
        assert!(short["parts"]["items"][0].get("definition").is_none());
        let long = get_state(&view, &[], &json!({ "include": ["parts"], "detail": true })).unwrap();
        assert!(long["parts"]["items"][0]["definition"]["id"].is_string());
    }

    #[test]
    fn the_selection_is_resolved_so_this_needs_no_second_call() {
        let project = sample();
        let placement = project.placements.keys().next().unwrap().to_string();
        let run = project.runs.keys().next().map(ToString::to_string);
        let mut selected = vec![SelectionRef { kind: "placement".to_string(), id: placement.clone() }, SelectionRef { kind: "placement".to_string(), id: "gone".to_string() }];
        if let Some(run) = &run {
            selected.push(SelectionRef { kind: "run".to_string(), id: run.clone() });
        }
        let state = get_state(&app_view(selected), &[], &json!({ "include": ["selection", "project"] })).unwrap();
        let items = state["selection"]["items"].as_array().unwrap();
        assert_eq!(items[0]["id"], placement);
        assert!(items[0]["name"].is_string());
        assert!(items[0]["ports"].is_array());
        assert!(items[0]["checks"].is_array());
        assert_eq!(items[1], json!({ "kind": "placement", "id": "gone" }));
        if run.is_some() {
            assert!(items[2]["conductors"].is_array());
        }
        assert_eq!(state["project"]["source"], "open app");
        assert_eq!(state["project"]["isDirty"], true);
    }

    #[test]
    fn a_file_says_it_has_no_selection() {
        let state = get_state(&file_view(), &[], &json!({ "include": ["selection"] })).unwrap();
        assert!(state["selection"]["note"].is_string());
    }

    #[test]
    fn check_filters_and_always_says_it_isnt_a_safety_statement() {
        let project = sample();
        let all = check(&project, &[], &json!({}));
        assert_eq!(all["notice"], NOT_A_SAFETY_STATEMENT);
        let total = all["total"].as_u64().unwrap();
        assert!(total > 0);
        assert!(all["findings"][0]["working"].is_object());
        let none = check(&project, &[], &json!({ "ruleId": "no.such.rule" }));
        assert_eq!(none["total"], 0);
        let errors = check(&project, &[], &json!({ "severity": ["error"] }));
        assert!(errors["findings"].as_array().unwrap().iter().all(|finding| finding["severity"] == "error"));
    }

    #[test]
    fn simulate_tries_a_scenario_without_touching_the_project() {
        let project = sample();
        let id = project.placements.keys().next().unwrap().to_string();
        let before = project.clone();
        let trial = simulate(&project, &[], &json!({ "on": [id] })).unwrap();
        assert_eq!(trial["scenario"]["on"][0], id);
        assert_eq!(trial["scenario"]["isTrial"], true);
        assert_eq!(project, before);
        let unchanged = simulate(&project, &[], &json!({})).unwrap();
        assert_eq!(unchanged["scenario"]["isTrial"], false);
        let all_on = simulate(&project, &[], &json!({ "isAllOn": true, "off": [id] })).unwrap();
        assert!(!all_on["scenario"]["on"].as_array().unwrap().iter().any(|on| on == &json!(id)));
    }

    #[test]
    fn simulate_names_what_it_doesnt_know() {
        assert!(simulate(&sample(), &[], &json!({ "on": ["gone"] })).unwrap_err().contains("gone"));
    }

    #[test]
    fn suggest_answers_a_bounded_list() {
        let answer = suggest(&sample(), &[], &json!({ "kind": "no-such-kind" }));
        assert_eq!(answer["total"], 0);
        assert_eq!(answer["notice"], NOT_A_SAFETY_STATEMENT);
    }
}
