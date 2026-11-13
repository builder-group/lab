//! A thin JSON boundary over the core. Text goes in and text comes out, and every result is an envelope, so the core
//! has one interface whatever calls it: `{ "ok": true, "value": ... }` or `{ "ok": false, "issues": [...] }`.

use serde::Serialize;
use wasm_bindgen::prelude::*;
use yadori_core::part::PartDefinition;
use yadori_core::project::Project;
use yadori_core::{Pack, PackFiles, PackLoad, ValidationCode, ValidationIssue};

#[derive(Serialize)]
#[serde(untagged)]
enum Envelope<T> {
    Ok { ok: bool, value: T },
    Err { ok: bool, issues: Vec<ValidationIssue> },
}

/// Written straight to text, as an analysis is large and a tree of values on the way costs as much again
fn envelope<T: Serialize>(result: Result<T, Vec<ValidationIssue>>) -> String {
    let wrapped = match result {
        Ok(value) => Envelope::Ok { ok: true, value },
        Err(issues) => Envelope::Err { ok: false, issues },
    };
    return serde_json::to_string(&wrapped).unwrap_or_else(|error| format!("{{\"ok\":false,\"issues\":[{{\"code\":\"schema-mismatch\",\"path\":\"\",\"message\":{:?}}}]}}", error.to_string()));
}

fn parse_input<T: serde::de::DeserializeOwned>(text: &str, what: &str) -> Result<T, Vec<ValidationIssue>> {
    return serde_json::from_str(text).map_err(|error| {
        vec![ValidationIssue {
            code: ValidationCode::SchemaMismatch,
            path: what.to_string(),
            message: error.to_string(),
        }]
    });
}

/// A new project with one canvas
#[wasm_bindgen(js_name = emptyProject)]
pub fn empty_project() -> String {
    return envelope::<Project>(Ok(Project::empty()));
}

/// Parses and validates a project file's text
#[wasm_bindgen(js_name = parseProject)]
pub fn parse_project(text: &str) -> String {
    return envelope(yadori_core::parse_project(text));
}

/// The text to save, in a stable order
#[wasm_bindgen(js_name = serializeProject)]
pub fn serialize_project(project_json: &str) -> String {
    let result = yadori_core::parse_project(project_json).and_then(|project| {
        return serde_json::to_string_pretty(&project).map_err(|error| {
            vec![ValidationIssue {
                code: ValidationCode::SchemaMismatch,
                path: String::new(),
                message: error.to_string(),
            }]
        });
    });
    return envelope(result);
}

/// `packs_json` is an array of packs from `buildPack`
#[wasm_bindgen]
pub fn analyze(project_json: &str, packs_json: &str) -> String {
    let result = parse_input::<Project>(project_json, "project").and_then(|project| {
        let packs = parse_input::<Vec<Pack>>(packs_json, "packs")?;
        return Ok(yadori_core::analyze(&project, &packs));
    });
    return envelope(result);
}

/// Writes what these checks read now on their dismissals, so each can reopen when that has materially changed
#[wasm_bindgen(js_name = recordDismissals)]
pub fn record_dismissals(project_json: &str, packs_json: &str, keys_json: &str) -> String {
    let result = parse_input::<Project>(project_json, "project").and_then(|project| {
        let packs = parse_input::<Vec<Pack>>(packs_json, "packs")?;
        let keys = parse_input::<Vec<String>>(keys_json, "keys")?;
        return Ok(yadori_core::analysis::dismissal::record(&project, &packs, &keys));
    });
    return envelope(result);
}

/// Turns the raw text of a pack's files into a validated pack
#[wasm_bindgen(js_name = buildPack)]
pub fn build_pack(files_json: &str) -> String {
    let result = parse_input::<PackFiles>(files_json, "files").and_then(|files| yadori_core::build_pack(&files));
    return envelope(result);
}

/// A part's look from its definition, for parts not on the parts list yet
#[wasm_bindgen(js_name = partLook)]
pub fn part_look(definition_json: &str) -> String {
    return envelope(parse_input::<PartDefinition>(definition_json, "definition").map(|definition| definition.look()));
}

/// What's wrong with a definition going onto the parts list, as an empty list when nothing is
#[wasm_bindgen(js_name = validatePart)]
pub fn validate_part(definition_json: &str) -> String {
    return envelope(parse_input::<PartDefinition>(definition_json, "definition").and_then(|definition| yadori_core::validate_project_part(&definition)));
}

/// Rejects a loaded pack that conflicts with those before it
#[wasm_bindgen(js_name = settlePackLoads)]
pub fn settle_pack_loads(loads_json: &str) -> String {
    return envelope(parse_input::<Vec<PackLoad>>(loads_json, "loads").map(yadori_core::settle_pack_loads));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn answers_with_an_envelope_and_never_panics_on_bad_input() {
        let ok: Value = serde_json::from_str(&empty_project()).unwrap();
        assert_eq!(ok["ok"], true);

        for answer in [parse_project("nope"), analyze("nope", "[]"), analyze(&ok["value"].to_string(), "nope"), build_pack("{}"), settle_pack_loads("1"), part_look("{}")] {
            let answer: Value = serde_json::from_str(&answer).unwrap();
            assert_eq!(answer["ok"], false);
            assert!(answer["issues"][0]["code"].is_string());
        }
    }

    #[test]
    fn analyzes_an_empty_project() {
        let project: Value = serde_json::from_str(&empty_project()).unwrap();
        let answer: Value = serde_json::from_str(&analyze(&project["value"].to_string(), "[]")).unwrap();
        assert_eq!(answer["ok"], true);
        assert_eq!(answer["value"]["budget"]["isComplete"], true);
    }
}
