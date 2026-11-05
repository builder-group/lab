use super::{Issues, ValidationCode};
use crate::analysis::modules;
use crate::fact::{Fact, FactValue, Facts};
use crate::ids::SourceId;
use crate::part::{PartDefinition, Port};
use crate::units::{Millimetres, Quantity};
use std::collections::{BTreeMap, HashSet};

/// Where a definition lives decides how it stores images
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PartHome {
    /// A person's own images are embedded as data URIs, or linked
    Project,
    /// A pack's parts store a link
    Pack,
}

fn image(value: Option<&str>, home: PartHome, path: String, issues: &mut Issues) {
    let Some(value) = value else {
        return;
    };
    let is_link = value.starts_with("https://") || value.starts_with("http://");
    let is_embedded = ["data:image/png;", "data:image/jpeg;", "data:image/webp;", "data:image/gif;"].iter().any(|prefix| value.starts_with(prefix));
    let is_allowed = is_link || (home == PartHome::Project && is_embedded);
    if !is_allowed {
        let message = match home {
            PartHome::Project => "must be a link or a PNG, JPEG, WebP or GIF data URI",
            PartHome::Pack => "must be a link: a pack's parts don't embed images",
        };
        issues.add(ValidationCode::InvalidImage, path, message);
    }
}

/// Checks one definition, in a project or a pack. `path` is where it sits.
pub(crate) fn validate_part(definition: &PartDefinition, home: PartHome, path: &str, issues: &mut Issues) {
    issues.text(definition.id.as_str(), format!("{path}.id"));
    issues.text(&definition.name, format!("{path}.name"));

    if let Some(body) = &definition.body {
        length_fact(&body.width, &definition.sources, &format!("{path}.body.width"), issues);
        length_fact(&body.height, &definition.sources, &format!("{path}.body.height"), issues);
        length_fact(&body.depth, &definition.sources, &format!("{path}.body.depth"), issues);
    }

    if let Some(art) = &definition.art {
        let is_inside_pack = art.starts_with("art/") && art.ends_with(".svg") && !art.contains("..");
        if !is_inside_pack {
            issues.add(ValidationCode::ArtPathInvalid, format!("{path}.art"), format!("`{art}` must be an `art/*.svg` path inside the pack"));
        }
    }

    if let Some(svg) = &definition.art_svg {
        match home {
            PartHome::Pack => issues.add(ValidationCode::ArtPathInvalid, format!("{path}.artSvg"), "a pack's part points at its drawing with `art`, it doesn't embed one"),
            PartHome::Project => {
                if let Some(problem) = super::art::unsafe_content(svg) {
                    issues.add(ValidationCode::ArtUnsafe, format!("{path}.artSvg"), format!("the drawing {problem}"));
                }
            }
        }
    }

    image(definition.image.as_deref(), home, format!("{path}.image"), issues);
    image(definition.reference_image.as_deref(), home, format!("{path}.referenceImage"), issues);

    let mut port_ids = HashSet::new();
    for (index, port) in definition.ports.iter().enumerate() {
        let port_path = format!("{path}.ports.{index}");
        if !port_ids.insert(port.id.as_str()) {
            issues.add(ValidationCode::DuplicatePort, format!("{port_path}.id"), format!("port `{}` appears twice", port.id));
        }
        issues.text(port.id.as_str(), format!("{port_path}.id"));
        issues.text(&port.name, format!("{port_path}.name"));
        issues.text(port.kind.as_str(), format!("{port_path}.kind"));
        port_inside_body(definition, port, &port_path, issues);
        open_facts(&port.facts, &definition.sources, &format!("{port_path}.facts"), issues);
    }

    for (index, behaviour) in definition.behaviours.iter().enumerate() {
        let behaviour_path = format!("{path}.behaviours.{index}");
        issues.text(&behaviour.behaviour_type, format!("{behaviour_path}.type"));
        open_facts(&behaviour.facts, &definition.sources, &format!("{behaviour_path}.facts"), issues);
        let Some(spec) = modules::behaviour_spec(&behaviour.behaviour_type) else {
            continue;
        };
        for fact_spec in spec.facts {
            let Some(known) = behaviour.facts.get(fact_spec.name).and_then(Fact::details) else {
                continue;
            };
            if known.unit.as_deref() != Some(fact_spec.unit) || !matches!(known.value, FactValue::Number(_)) {
                issues.add(
                    ValidationCode::FactUnitMismatch,
                    format!("{behaviour_path}.facts.{}", fact_spec.name),
                    format!("must be a number in `{}`", fact_spec.unit),
                );
            }
        }
    }

    if let Some(material) = &definition.material {
        issues.text(&material.kind, format!("{path}.material.kind"));
        for (index, length) in material.roll_lengths.iter().enumerate() {
            if !(length.get() > 0.0) {
                issues.add(ValidationCode::InvalidRollLength, format!("{path}.material.rollLengths.{index}"), "a roll length must be more than zero");
            }
        }
        open_facts(&material.facts, &definition.sources, &format!("{path}.material.facts"), issues);
    }

    if let Some(price) = &definition.price {
        issues.non_negative(price.amount, format!("{path}.price.amount"));
        issues.currency(price.currency.as_str(), format!("{path}.price.currency"));
        issues.date(price.date.as_deref(), format!("{path}.price.date"));
    }

    for (index, observation) in definition.price_history.iter().enumerate() {
        let observation_path = format!("{path}.priceHistory.{index}");
        issues.non_negative(observation.amount, format!("{observation_path}.amount"));
        issues.currency(observation.currency.as_str(), format!("{observation_path}.currency"));
        issues.date(Some(&observation.date), format!("{observation_path}.date"));
    }

    for (id, source) in &definition.sources {
        issues.text(&source.title, format!("{path}.sources.{id}.title"));
        issues.date(source.date.as_deref(), format!("{path}.sources.{id}.date"));
    }
}

fn port_inside_body(definition: &PartDefinition, port: &Port, path: &str, issues: &mut Issues) {
    let Some(body) = &definition.body else {
        return;
    };
    let width = body.width.details().map(|known| known.value);
    let height = body.height.details().map(|known| known.value);
    let is_past = |value: Millimetres, limit: Option<Millimetres>| match limit {
        Some(limit) => value.get() < 0.0 || value.get() > limit.get(),
        None => false,
    };
    if is_past(port.x, width) || is_past(port.y, height) {
        issues.add(ValidationCode::PortOutsideBody, path, format!("port `{}` is outside the body", port.id));
    }
}

fn length_fact(fact: &Fact<Millimetres>, sources: &BTreeMap<SourceId, crate::part::Source>, path: &str, issues: &mut Issues) {
    let Some(known) = fact.details() else {
        return;
    };
    if known.unit.as_deref() != Some(Millimetres::UNIT) {
        issues.add(ValidationCode::FactUnitMismatch, path, format!("must be in `{}`", Millimetres::UNIT));
    }
    if !(known.value.get() > 0.0) {
        issues.add(ValidationCode::EmptySize, path, "must be more than zero, or null when unknown");
    }
    source_exists(known.source.as_ref(), sources, path, issues);
}

fn open_facts(facts: &Facts, sources: &BTreeMap<SourceId, crate::part::Source>, path: &str, issues: &mut Issues) {
    for (name, fact) in facts {
        if let Some(known) = fact.details() {
            source_exists(known.source.as_ref(), sources, &format!("{path}.{name}"), issues);
        }
    }
}

fn source_exists(source: Option<&SourceId>, sources: &BTreeMap<SourceId, crate::part::Source>, path: &str, issues: &mut Issues) {
    let Some(source) = source else {
        return;
    };
    if !sources.contains_key(source) {
        issues.add(ValidationCode::UnknownFactSource, format!("{path}.source"), format!("source `{source}` isn't in this part's `sources`"));
    }
}
