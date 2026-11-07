use super::part::{validate_part, PartHome};
use super::{parse_strict, Issues, ValidationCode, ValidationIssue};
use crate::ids::{FrameId, GroupId};
use crate::project::{Frame, Group, Placement, PortRef, Project, Run, PROJECT_FORMAT};
use crate::part::StockUnit;
use std::collections::HashSet;

/// Parses and validates the text of a project file
pub fn parse_project(text: &str) -> Result<Project, Vec<ValidationIssue>> {
    let value: serde_json::Value = parse_strict(text, "").map_err(|issue| vec![issue])?;
    let format = value.get("format").and_then(serde_json::Value::as_str);
    if format != Some(PROJECT_FORMAT) {
        return Err(vec![ValidationIssue {
            code: ValidationCode::UnsupportedFormat,
            path: "format".to_string(),
            message: format!("expected `{PROJECT_FORMAT}`, got {}", value.get("format").map(ToString::to_string).unwrap_or_else(|| "nothing".to_string())),
        }]);
    }
    let project: Project = parse_strict(text, "").map_err(|issue| vec![issue])?;
    validate_project(&project)?;
    return Ok(project);
}

pub fn validate_project(project: &Project) -> Result<(), Vec<ValidationIssue>> {
    let mut issues = Issues::default();

    if project.format != PROJECT_FORMAT {
        issues.add(ValidationCode::UnsupportedFormat, "format", format!("expected `{PROJECT_FORMAT}`"));
    }

    canvases(project, &mut issues);
    parts(project, &mut issues);
    placements(project, &mut issues);
    frames_and_groups(project, &mut issues);
    runs(project, &mut issues);
    joints(project, &mut issues);

    for (id, note) in &project.notes {
        canvas_exists(project, note.canvas_id.as_str(), format!("notes.{id}.canvasId"), &mut issues);
    }
    for (index, id) in project.scenario.on.iter().enumerate() {
        if !project.placements.contains_key(id) {
            issues.add(ValidationCode::UnknownPlacement, format!("scenario.on.{index}"), format!("placement `{id}` doesn't exist"));
        }
    }
    for (index, id) in project.scenario.open.iter().enumerate() {
        if !project.placements.contains_key(id) {
            issues.add(ValidationCode::UnknownPlacement, format!("scenario.open.{index}"), format!("placement `{id}` doesn't exist"));
        }
    }

    return issues.into_result();
}

fn canvases(project: &Project, issues: &mut Issues) {
    if project.canvases.is_empty() {
        issues.add(ValidationCode::NoCanvas, "canvases", "a project has at least one canvas");
    }
    let mut seen = HashSet::new();
    for (index, canvas) in project.canvases.iter().enumerate() {
        issues.text(canvas.id.as_str(), format!("canvases.{index}.id"));
        issues.text(&canvas.name, format!("canvases.{index}.name"));
        if !seen.insert(canvas.id.as_str()) {
            issues.add(ValidationCode::DuplicateCanvas, format!("canvases.{index}.id"), format!("canvas `{}` appears twice", canvas.id));
        }
    }
}

fn canvas_exists(project: &Project, id: &str, path: String, issues: &mut Issues) {
    if !project.canvases.iter().any(|canvas| canvas.id.as_str() == id) {
        issues.add(ValidationCode::UnknownCanvas, path, format!("canvas `{id}` doesn't exist"));
    }
}

fn parts(project: &Project, issues: &mut Issues) {
    for (id, part) in &project.parts {
        let path = format!("parts.{id}");
        validate_part(&part.definition, PartHome::Project, &format!("{path}.definition"), issues);
        issues.non_negative(part.extra_quantity, format!("{path}.extraQuantity"));
        if part.definition.unit == StockUnit::Piece && part.extra_quantity.fract() != 0.0 {
            issues.add(ValidationCode::NotAWholeNumber, format!("{path}.extraQuantity"), "a part counted in pieces needs a whole number");
        }
        if let Some(paid) = &part.purchase.price_paid {
            issues.non_negative(paid.amount, format!("{path}.purchase.pricePaid.amount"));
            issues.currency(paid.currency.as_str(), format!("{path}.purchase.pricePaid.currency"));
        }
    }
}

fn placements(project: &Project, issues: &mut Issues) {
    for (id, placement) in &project.placements {
        let path = format!("placements.{id}");
        placement_links(project, placement, &path, issues);
        if placement.rotation > 3 {
            issues.add(ValidationCode::InvalidRotation, format!("{path}.rotation"), "rotation is 0 to 3 quarter turns");
        }
    }
}

fn placement_links(project: &Project, placement: &Placement, path: &str, issues: &mut Issues) {
    canvas_exists(project, placement.canvas_id.as_str(), format!("{path}.canvasId"), issues);
    if !project.parts.contains_key(&placement.part_id) {
        issues.add(ValidationCode::UnknownPart, format!("{path}.partId"), format!("part `{}` isn't on the parts list", placement.part_id));
    }
    if let Some(frame_id) = &placement.frame_id {
        match project.frames.get(frame_id) {
            None => issues.add(ValidationCode::UnknownFrame, format!("{path}.frameId"), format!("frame `{frame_id}` doesn't exist")),
            Some(frame) if frame.canvas_id != placement.canvas_id => {
                issues.add(ValidationCode::FrameOnOtherCanvas, format!("{path}.frameId"), format!("frame `{frame_id}` is on another canvas"));
            }
            Some(_) => {}
        }
    }
    if let Some(group_id) = &placement.group_id {
        if !project.groups.contains_key(group_id) {
            issues.add(ValidationCode::UnknownGroup, format!("{path}.groupId"), format!("group `{group_id}` doesn't exist"));
        }
    }
}

fn frames_and_groups(project: &Project, issues: &mut Issues) {
    for (id, frame) in &project.frames {
        let path = format!("frames.{id}");
        canvas_exists(project, frame.canvas_id.as_str(), format!("{path}.canvasId"), issues);
        issues.text(&frame.name, format!("{path}.name"));
        if !(frame.width.0 > 0.0 && frame.height.0 > 0.0) {
            issues.add(ValidationCode::EmptySize, path.clone(), "a frame needs a width and a height");
        }
        if let Some(group_id) = &frame.group_id {
            if !project.groups.contains_key(group_id) {
                issues.add(ValidationCode::UnknownGroup, format!("{path}.groupId"), format!("group `{group_id}` doesn't exist"));
            }
        }
        frame_parent(project, id, frame, &path, issues);
    }
    for (id, group) in &project.groups {
        issues.text(&group.name, format!("groups.{id}.name"));
        group_parent(project, id, group, issues);
    }
}

fn frame_parent(project: &Project, id: &FrameId, frame: &Frame, path: &str, issues: &mut Issues) {
    let Some(parent_id) = &frame.parent_id else {
        return;
    };
    match project.frames.get(parent_id) {
        None => issues.add(ValidationCode::UnknownFrame, format!("{path}.parentId"), format!("frame `{parent_id}` doesn't exist")),
        Some(parent) if parent.canvas_id != frame.canvas_id => {
            issues.add(ValidationCode::FrameOnOtherCanvas, format!("{path}.parentId"), format!("frame `{parent_id}` is on another canvas"));
        }
        Some(_) => {}
    }
    let mut seen = vec![id];
    let mut next = frame.parent_id.as_ref();
    while let Some(ancestor) = next {
        if seen.contains(&ancestor) {
            issues.add(ValidationCode::UnknownFrame, format!("{path}.parentId"), "a frame can't sit inside itself");
            return;
        }
        seen.push(ancestor);
        next = project.frames.get(ancestor).and_then(|parent| parent.parent_id.as_ref());
    }
}

fn group_parent(project: &Project, id: &GroupId, group: &Group, issues: &mut Issues) {
    let path = format!("groups.{id}.parentId");
    let Some(parent_id) = &group.parent_id else {
        return;
    };
    if !project.groups.contains_key(parent_id) {
        issues.add(ValidationCode::UnknownGroup, path.clone(), format!("group `{parent_id}` doesn't exist"));
    }
    let mut seen = vec![id];
    let mut next = group.parent_id.as_ref();
    while let Some(ancestor) = next {
        if seen.contains(&ancestor) {
            issues.add(ValidationCode::UnknownGroup, path, "a group can't sit inside itself");
            return;
        }
        seen.push(ancestor);
        next = project.groups.get(ancestor).and_then(|parent| parent.parent_id.as_ref());
    }
}

fn runs(project: &Project, issues: &mut Issues) {
    for (id, run) in &project.runs {
        let path = format!("runs.{id}");
        canvas_exists(project, run.canvas_id.as_str(), format!("{path}.canvasId"), issues);
        run_material(project, run, &path, issues);
        run_length(run, &path, issues);
        for (index, conductor) in run.conductors.iter().enumerate() {
            let conductor_path = format!("{path}.conductors.{index}");
            port_pair(project, &conductor.a, &conductor.b, &conductor_path, issues);
            for port in [&conductor.a, &conductor.b] {
                if let Some(placement) = project.placements.get(&port.placement_id) {
                    if placement.canvas_id != run.canvas_id {
                        issues.add(ValidationCode::ConnectionAcrossCanvases, conductor_path.clone(), format!("placement `{}` is on another canvas than this run", port.placement_id));
                    }
                }
            }
        }
    }
}

fn run_material(project: &Project, run: &Run, path: &str, issues: &mut Issues) {
    let Some(material_id) = &run.material_id else {
        return;
    };
    match project.parts.get(material_id) {
        None => issues.add(ValidationCode::UnknownPart, format!("{path}.materialId"), format!("part `{material_id}` isn't on the parts list")),
        Some(part) if part.definition.material.is_none() => {
            issues.add(ValidationCode::NotAMaterial, format!("{path}.materialId"), format!("part `{material_id}` has no `material` section"));
        }
        Some(_) => {}
    }
}

fn run_length(run: &Run, path: &str, issues: &mut Issues) {
    issues.non_negative(run.extra_metres.0, format!("{path}.extraMetres"));
    match run.length.metres {
        Some(metres) => issues.non_negative(metres.0, format!("{path}.length.metres")),
        None if run.length.status == crate::project::LengthStatus::Confirmed => {
            issues.add(ValidationCode::ConfirmedLengthUnknown, format!("{path}.length"), "a confirmed length needs a number");
        }
        None => {}
    }
}

fn joints(project: &Project, issues: &mut Issues) {
    for (id, joint) in &project.joints {
        let path = format!("joints.{id}");
        port_pair(project, &joint.a, &joint.b, &path, issues);
        let canvas_of = |port: &PortRef| project.placements.get(&port.placement_id).map(|placement| placement.canvas_id.clone());
        if let (Some(a), Some(b)) = (canvas_of(&joint.a), canvas_of(&joint.b)) {
            if a != b {
                issues.add(ValidationCode::ConnectionAcrossCanvases, path, "a joint's ports must be on one canvas");
            }
        }
    }
}

fn port_pair(project: &Project, a: &PortRef, b: &PortRef, path: &str, issues: &mut Issues) {
    port_exists(project, a, &format!("{path}.a"), issues);
    port_exists(project, b, &format!("{path}.b"), issues);
    if a == b {
        issues.add(ValidationCode::PortJoinedToItself, path, "a port can't connect to itself");
    }
}

fn port_exists(project: &Project, port: &PortRef, path: &str, issues: &mut Issues) {
    let Some(placement) = project.placements.get(&port.placement_id) else {
        issues.add(ValidationCode::UnknownPlacement, format!("{path}.placementId"), format!("placement `{}` doesn't exist", port.placement_id));
        return;
    };
    let Some(part) = project.parts.get(&placement.part_id) else {
        // Reported on the placement itself
        return;
    };
    if !part.definition.ports.iter().any(|candidate| candidate.id == port.port_id) {
        issues.add(ValidationCode::UnknownPort, format!("{path}.portId"), format!("part `{}` has no port `{}`", placement.part_id, port.port_id));
    }
}
