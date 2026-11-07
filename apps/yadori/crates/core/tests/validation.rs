mod common;

use common::*;
use serde_json::{json, Value};
use yadori_core::project::PROJECT_FORMAT;
use yadori_core::{build_pack, parse_project, settle_pack_loads, validate_catalog, PackLoad, PackLoadOrigin, Project, ValidationCode};

fn codes(project: &Value) -> Vec<ValidationCode> {
    return parse_project(&project.to_string()).unwrap_err().into_iter().map(|issue| issue.code).collect();
}

fn with_battery() -> Value {
    let mut project = project_json();
    project["parts"]["battery"] = listed(pack_part(&sample_pack(), "core-sample/battery"));
    project["placements"]["a"] = placed("battery");
    project["placements"]["b"] = placed("battery");
    return project;
}

/// So `6` in a file equals the `6.0` Rust writes
fn numbers_as_floats(value: Value) -> Value {
    return match value {
        Value::Number(number) => json!(number.as_f64().unwrap()),
        Value::Array(items) => Value::Array(items.into_iter().map(numbers_as_floats).collect()),
        Value::Object(fields) => Value::Object(fields.into_iter().map(|(key, field)| (key, numbers_as_floats(field))).collect()),
        other => other,
    };
}

#[test]
fn an_empty_project_round_trips() {
    let empty = Project::empty();
    assert_eq!(empty.format, PROJECT_FORMAT);
    assert_eq!(empty.canvases.len(), 1);
    let text = serde_json::to_string(&empty).unwrap();
    assert_eq!(parse_project(&text).unwrap(), empty);
}

#[test]
fn the_sample_fixture_is_valid_and_keeps_every_field_through_a_round_trip() {
    let text = std::fs::read_to_string(app_root().join("crates/core/tests/fixtures/sample-van.yadori")).unwrap();
    let project = parse_project(&text).unwrap();
    let saved = serde_json::to_value(&project).unwrap();
    let original: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(numbers_as_floats(saved), numbers_as_floats(original));
}

#[test]
fn rejects_text_that_isnt_json() {
    assert_eq!(parse_project("{ nope").unwrap_err()[0].code, ValidationCode::MalformedJson);
}

#[test]
fn rejects_another_format() {
    let mut project = project_json();
    project["format"] = json!("yadori.project/9");
    assert_eq!(codes(&project), [ValidationCode::UnsupportedFormat]);
}

#[test]
fn rejects_unknown_fields_and_says_where() {
    let mut project = with_battery();
    project["placements"]["a"]["colour"] = json!("red");
    let issues = parse_project(&project.to_string()).unwrap_err();
    assert_eq!(issues[0].code, ValidationCode::SchemaMismatch);
    assert_eq!(issues[0].path, "placements.a.colour");
}

#[test]
fn a_project_needs_a_canvas() {
    let mut project = project_json();
    project["canvases"] = json!([]);
    assert_eq!(codes(&project), [ValidationCode::NoCanvas]);
}

#[test]
fn reports_every_broken_link_with_a_named_code() {
    let mut project = with_battery();
    project["placements"]["a"]["canvasId"] = json!("nowhere");
    project["placements"]["a"]["partId"] = json!("nothing");
    project["placements"]["a"]["frameId"] = json!("no-frame");
    project["placements"]["a"]["groupId"] = json!("no-group");
    project["placements"]["b"]["rotation"] = json!(4);
    project["joints"]["j"] = json!({ "a": port("b", "missing"), "b": port("ghost", "positive") });
    project["scenario"]["on"] = json!(["ghost"]);
    let found = codes(&project);
    for code in [ValidationCode::UnknownCanvas, ValidationCode::UnknownPart, ValidationCode::UnknownFrame, ValidationCode::UnknownGroup, ValidationCode::InvalidRotation, ValidationCode::UnknownPort, ValidationCode::UnknownPlacement] {
        assert!(found.contains(&code), "expected {code:?} in {found:?}");
    }
}

#[test]
fn a_run_material_must_be_a_material() {
    let mut project = with_battery();
    project["runs"]["r"] = run(Some("battery"), Some(1.0), "drawn", json!([]));
    assert_eq!(codes(&project), [ValidationCode::NotAMaterial]);
}

#[test]
fn a_confirmed_length_needs_a_number() {
    let mut project = project_json();
    project["runs"]["r"] = run(None, None, "confirmed", json!([]));
    assert_eq!(codes(&project), [ValidationCode::ConfirmedLengthUnknown]);
}

#[test]
fn rejects_a_negative_length() {
    let mut project = project_json();
    project["runs"]["r"] = run(None, Some(-1.0), "drawn", json!([]));
    assert_eq!(codes(&project), [ValidationCode::NegativeValue]);
}

#[test]
fn rejects_a_port_joined_to_itself() {
    let mut project = with_battery();
    project["joints"]["j"] = json!({ "a": port("a", "positive"), "b": port("a", "positive") });
    assert_eq!(codes(&project), [ValidationCode::PortJoinedToItself]);
}

#[test]
fn rejects_connections_across_canvases() {
    let mut project = with_battery();
    project["canvases"].as_array_mut().unwrap().push(json!({ "id": "c2", "name": "Second", "kind": "connections" }));
    project["placements"]["b"]["canvasId"] = json!("c2");
    project["joints"]["j"] = json!({ "a": port("a", "positive"), "b": port("b", "positive") });
    assert_eq!(codes(&project), [ValidationCode::ConnectionAcrossCanvases]);
}

#[test]
fn a_frame_must_be_on_the_placements_canvas() {
    let mut project = with_battery();
    project["canvases"].as_array_mut().unwrap().push(json!({ "id": "c2", "name": "Second", "kind": "connections" }));
    project["frames"]["f"] = json!({ "canvasId": "c2", "name": "Bay", "x": 0, "y": 0, "width": 10, "height": 10, "isRealSize": true, "groupId": null });
    project["placements"]["a"]["frameId"] = json!("f");
    assert_eq!(codes(&project), [ValidationCode::FrameOnOtherCanvas]);
}

#[test]
fn a_price_observation_needs_a_date_and_a_real_amount() {
    let mut project = with_battery();
    project["parts"]["battery"]["definition"]["priceHistory"] = json!([{ "amount": -1, "currency": "EUR", "date": "soon", "seller": null, "link": null, "recordedBy": "agent" }]);
    let found = codes(&project);
    assert!(found.contains(&ValidationCode::NegativeValue));
    assert!(found.contains(&ValidationCode::InvalidDate));
}

#[test]
fn a_part_counted_in_pieces_needs_a_whole_extra_quantity() {
    let mut project = with_battery();
    project["parts"]["battery"]["extraQuantity"] = json!(1.5);
    assert_eq!(codes(&project), [ValidationCode::NotAWholeNumber]);
}

#[test]
fn checks_a_pinned_definition_like_a_pack_part() {
    let mut project = with_battery();
    project["parts"]["battery"]["definition"]["body"]["width"]["unit"] = json!("cm");
    project["parts"]["battery"]["definition"]["ports"][0]["x"] = json!(9000);
    project["parts"]["battery"]["definition"]["ports"][1]["id"] = json!("positive");
    project["parts"]["battery"]["definition"]["price"]["currency"] = json!("euro");
    project["parts"]["battery"]["definition"]["behaviours"][0]["facts"]["nominalVoltage"]["unit"] = json!("mV");
    project["parts"]["battery"]["definition"]["ports"][0]["facts"]["studSize"]["source"] = json!("nowhere");
    let found = codes(&project);
    for code in [ValidationCode::FactUnitMismatch, ValidationCode::PortOutsideBody, ValidationCode::DuplicatePort, ValidationCode::InvalidCurrency, ValidationCode::UnknownFactSource] {
        assert!(found.contains(&code), "expected {code:?} in {found:?}");
    }
}

fn sample_files() -> yadori_core::PackFiles {
    return read_pack_files(&app_root().join("crates/core/tests/packs/core-sample"));
}

fn pack_codes(files: &yadori_core::PackFiles) -> Vec<ValidationCode> {
    return build_pack(files).unwrap_err().into_iter().map(|issue| issue.code).collect();
}

fn edit_file(file: &mut yadori_core::PackFile, edit: impl Fn(&mut Value)) {
    let mut value: Value = serde_json::from_str(&file.text).unwrap();
    edit(&mut value);
    file.text = value.to_string();
}

#[test]
fn the_sample_pack_loads_through_validation() {
    let pack = sample_pack();
    assert_eq!(pack.parts.len(), 2);
    assert_eq!(pack.port_kinds.len(), 2);
    assert_eq!(pack.rules.len(), 1);
    assert!(validate_catalog(&[pack]).is_empty());
}

#[test]
fn a_pack_names_a_file_in_its_errors() {
    let mut files = sample_files();
    files.parts[0].text = "{}".to_string();
    let issues = build_pack(&files).unwrap_err();
    assert_eq!(issues[0].code, ValidationCode::SchemaMismatch);
    assert!(issues[0].path.starts_with("parts/battery.json"));
}

#[test]
fn rejects_a_port_kind_the_pack_does_not_define() {
    let mut files = sample_files();
    edit_file(&mut files.parts[0], |part| part["ports"][0]["kind"] = json!("unheard-of"));
    assert_eq!(pack_codes(&files), [ValidationCode::UnknownPortKind]);
}

#[test]
fn a_required_pack_may_define_the_port_kind() {
    let mut files = sample_files();
    let mut manifest: Value = serde_json::from_str(&files.pack).unwrap();
    manifest["requires"] = json!(["some-other-pack"]);
    files.pack = manifest.to_string();
    edit_file(&mut files.parts[0], |part| part["ports"][0]["kind"] = json!("from-another-pack"));
    assert!(build_pack(&files).is_ok());
}

#[test]
fn rejects_a_drawing_that_does_not_match_its_body() {
    let mut files = sample_files();
    files.art[0].text = r#"<svg viewBox="0 0 10 10"></svg>"#.to_string();
    assert_eq!(pack_codes(&files), [ValidationCode::ArtViewBoxMismatch]);
}

#[test]
fn rejects_a_drawing_that_is_missing_or_unsafe() {
    let mut files = sample_files();
    files.art[0].text = r#"<svg viewBox="0 0 300 200"><script>x()</script></svg>"#.to_string();
    assert_eq!(pack_codes(&files), [ValidationCode::ArtUnsafe]);
    files.art.clear();
    assert_eq!(pack_codes(&files), [ValidationCode::ArtMissing]);
}

#[test]
fn a_drawing_on_a_part_with_unknown_size_needs_only_a_view_box() {
    let mut files = sample_files();
    edit_file(&mut files.parts[0], |part| part["body"]["width"] = json!(null));
    assert!(build_pack(&files).is_ok());
    files.art[0].text = "<svg></svg>".to_string();
    assert_eq!(pack_codes(&files), [ValidationCode::ArtViewBoxMismatch]);
}

#[test]
fn a_pack_stores_a_link_for_images_and_a_project_may_embed_them() {
    let embedded = "data:image/png;base64,iVBORw0KGgo=";
    let mut files = sample_files();
    edit_file(&mut files.parts[0], |part| part["image"] = json!(embedded));
    assert_eq!(pack_codes(&files), [ValidationCode::InvalidImage]);

    let mut files = sample_files();
    edit_file(&mut files.parts[0], |part| part["referenceImage"] = json!("https://example.com/photo.jpg"));
    assert!(build_pack(&files).is_ok());

    let mut project = with_battery();
    project["parts"]["battery"]["definition"]["image"] = json!(embedded);
    assert!(parse_project(&project.to_string()).is_ok());
    project["parts"]["battery"]["definition"]["image"] = json!("data:image/svg+xml;base64,PHN2Zz4=");
    assert_eq!(codes(&project), [ValidationCode::InvalidImage]);
}

#[test]
fn a_rule_needs_a_known_type_and_a_real_severity() {
    let mut files = sample_files();
    edit_file(&mut files.rules[0], |rule| rule["type"] = json!("mind-reading"));
    assert_eq!(pack_codes(&files), [ValidationCode::UnknownRuleType]);

    let mut files = sample_files();
    edit_file(&mut files.rules[0], |rule| rule["severity"] = json!("not-verified"));
    assert_eq!(pack_codes(&files), [ValidationCode::RuleSeverityNotAllowed]);

    let mut files = sample_files();
    edit_file(&mut files.rules[0], |rule| rule["params"] = json!({ "surprise": 1 }));
    assert_eq!(pack_codes(&files), [ValidationCode::RuleParams]);

    let mut files = sample_files();
    edit_file(&mut files.rules[0], |rule| rule["table"] = json!("missing"));
    let found = pack_codes(&files);
    assert!(found.contains(&ValidationCode::UnknownTable));
}

#[test]
fn a_rule_must_have_a_source() {
    let mut files = sample_files();
    edit_file(&mut files.rules[0], |rule| {
        rule.as_object_mut().unwrap().remove("source");
    });
    assert_eq!(pack_codes(&files), [ValidationCode::SchemaMismatch]);
}

#[test]
fn rejects_a_bad_manifest() {
    let mut files = sample_files();
    let mut manifest: Value = serde_json::from_str(&files.pack).unwrap();
    manifest["id"] = json!("Bad Id");
    manifest["version"] = json!("one");
    manifest["format"] = json!("nope");
    files.pack = manifest.to_string();
    let found = pack_codes(&files);
    for code in [ValidationCode::InvalidPackId, ValidationCode::InvalidPackVersion, ValidationCode::UnsupportedFormat] {
        assert!(found.contains(&code), "expected {code:?} in {found:?}");
    }
}

#[test]
fn a_table_row_must_fit_its_columns() {
    let mut files = sample_files();
    files.tables.push(yadori_core::PackFile {
        path: "tables/t.json".to_string(),
        text: json!({
            "id": "t", "name": "T",
            "source": { "title": "S", "link": null, "date": null, "access": "public" },
            "columns": [{ "id": "a", "unit": "mm2" }, { "id": "b", "unit": "A" }],
            "rows": [[1.5, 10], [2.5]]
        })
        .to_string(),
    });
    assert_eq!(pack_codes(&files), [ValidationCode::TableRowWidth]);
}

#[test]
fn a_later_pack_that_conflicts_is_rejected_and_the_first_kept() {
    let load = |pack: yadori_core::Pack| PackLoad {
        origin: PackLoadOrigin::Bundled,
        location: pack.manifest.id.to_string(),
        pack: Some(pack),
        issues: Vec::new(),
    };
    let mut other = sample_pack();
    other.manifest.id = yadori_core::ids::PackId::new("other");
    other.port_kinds[0].name = "Something else".to_string();
    let settled = settle_pack_loads(vec![load(sample_pack()), load(other)]);
    assert!(settled[0].pack.is_some());
    assert!(settled[1].pack.is_none());
    assert_eq!(settled[1].issues[0].code, ValidationCode::CatalogConflict);
}

#[test]
fn the_catalog_reports_conflicting_port_kinds_but_allows_identical_ones() {
    let mut other = sample_pack();
    other.manifest.id = yadori_core::ids::PackId::new("other");
    assert!(validate_catalog(&[sample_pack(), other.clone()]).is_empty());

    other.port_kinds[0].name = "Something else".to_string();
    let issues = validate_catalog(&[sample_pack(), other]);
    assert_eq!(issues[0].code, ValidationCode::CatalogConflict);
}
