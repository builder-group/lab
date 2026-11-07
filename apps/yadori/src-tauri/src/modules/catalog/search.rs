//! Finding parts across the loaded packs, in a short form, so a large catalog doesn't flood an agent

use super::shape::{part_shape, tidy, PartShape};
use serde::Serialize;
use serde_json::{json, Value};
use yadori_core::part::PartDefinition;
use yadori_core::Pack;

const DEFAULT_LIMIT: usize = 20;
const MAX_LIMIT: usize = 200;

#[derive(Debug, Clone, Default)]
pub struct CatalogQuery {
    pub text: Option<String>,
    pub category: Option<String>,
    pub port_kind: Option<String>,
    pub behaviour: Option<String>,
    pub material_kind: Option<String>,
    pub pack: Option<String>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogMatches {
    pub total: usize,
    pub parts: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_offset: Option<usize>,
}

pub fn search(packs: &[Pack], query: &CatalogQuery) -> CatalogMatches {
    let words: Vec<String> = query.text.as_deref().unwrap_or_default().split_whitespace().map(str::to_lowercase).collect();
    let mut found: Vec<(usize, &Pack, &PartDefinition)> = packs
        .iter()
        .flat_map(|pack| pack.parts.iter().map(move |part| (pack, part)))
        .filter(|(pack, part)| matches_filters(pack, part, query))
        .filter_map(|(pack, part)| score(part, &words).map(|score| (score, pack, part)))
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.2.name.cmp(&b.2.name)));

    let total = found.len();
    let offset = query.offset.unwrap_or(0);
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let parts = found.iter().skip(offset).take(limit).map(|(_, pack, part)| summary(pack, part)).collect();
    let next = offset + limit;
    return CatalogMatches {
        total,
        parts,
        next_offset: (next < total).then_some(next),
    };
}

/// The whole definition of one part, with its drawing, or none when no pack has it
pub fn details(packs: &[Pack], id: &str) -> Option<Value> {
    let (pack, part) = packs.iter().find_map(|pack| pack.parts.iter().find(|part| part.id.as_str() == id).map(|part| (pack, part)))?;
    let art = part.art.as_ref().and_then(|path| pack.art.get(path));
    let shape = part_shape(part, art.map(String::as_str));
    return Some(json!({
        "pack": { "id": pack.manifest.id, "version": pack.manifest.version },
        "definition": part,
        "look": part.look(),
        "shape": shape_summary(&shape),
        "svg": art,
    }));
}

/// Everything that can connect: what `add_part` may use, and what a new kind must not contradict
pub fn port_kinds(packs: &[Pack]) -> Value {
    let domains: Vec<Value> = packs.iter().flat_map(|pack| pack.domains.iter().map(move |domain| json!({ "id": domain.id, "name": domain.name, "analysis": domain.analysis, "pack": pack.manifest.id }))).collect();
    let kinds: Vec<Value> = packs.iter().flat_map(|pack| pack.port_kinds.iter().map(move |kind| json!({ "id": kind.id, "name": kind.name, "domain": kind.domain, "connectsTo": kind.connects_to, "pack": pack.manifest.id }))).collect();
    return json!({ "domains": domains, "kinds": kinds });
}

fn matches_filters(pack: &Pack, part: &PartDefinition, query: &CatalogQuery) -> bool {
    let is_same = |wanted: &Option<String>, actual: Option<&str>| wanted.as_deref().is_none_or(|wanted| actual.is_some_and(|actual| actual.eq_ignore_ascii_case(wanted)));
    return is_same(&query.category, part.category.as_deref())
        && is_same(&query.pack, Some(pack.manifest.id.as_str()))
        && is_same(&query.material_kind, part.material.as_ref().map(|material| material.kind.as_str()))
        && query.port_kind.as_deref().is_none_or(|kind| part.ports.iter().any(|port| port.kind.as_str() == kind))
        && query.behaviour.as_deref().is_none_or(|wanted| part.behaviours.iter().any(|behaviour| behaviour.behaviour_type == wanted));
}

/// None when a word doesn't appear. A word in the name counts for more than one elsewhere.
fn score(part: &PartDefinition, words: &[String]) -> Option<usize> {
    let name = part.name.to_lowercase();
    let rest = format!(
        "{} {} {} {} {}",
        part.id,
        part.brand.as_deref().unwrap_or_default(),
        part.model.as_deref().unwrap_or_default(),
        part.category.as_deref().unwrap_or_default(),
        part.behaviours.iter().map(|behaviour| behaviour.behaviour_type.as_str()).collect::<Vec<_>>().join(" ")
    )
    .to_lowercase();
    let mut total = 0;
    for word in words {
        if name.contains(word) {
            total += 2;
        } else if rest.contains(word) {
            total += 1;
        } else {
            return None;
        }
    }
    return Some(total);
}

/// What a part takes on the canvas, in millimetres at true size and further out. A dashed box's size isn't real.
fn shape_summary(shape: &PartShape) -> Value {
    let ports: Vec<Value> = shape.ports.iter().map(|port| json!({ "id": port.id, "x": tidy(port.x), "y": tidy(port.y), "side": port.side })).collect();
    return json!({ "isTrueScale": shape.is_true_scale, "width": tidy(shape.width), "height": tidy(shape.height), "ports": ports });
}

fn summary(pack: &Pack, part: &PartDefinition) -> Value {
    let shape = part_shape(part, part.art.as_ref().and_then(|path| pack.art.get(path)).map(String::as_str));
    let body = part.body.as_ref();
    let width = body.and_then(|body| body.width.details()).map(|known| known.value.0);
    let height = body.and_then(|body| body.height.details()).map(|known| known.value.0);
    return json!({
        "id": part.id,
        "pack": pack.manifest.id,
        "name": part.name,
        "brand": part.brand,
        "model": part.model,
        "category": part.category,
        "unit": part.unit,
        "look": part.look().state,
        "widthMm": width,
        "heightMm": height,
        "shape": { "isTrueScale": shape.is_true_scale, "width": tidy(shape.width), "height": tidy(shape.height) },
        "ports": part
            .ports
            .iter()
            .map(|port| {
                let placed = shape.ports.iter().find(|candidate| candidate.id == port.id.as_str());
                return json!({ "id": port.id, "name": port.name, "kind": port.kind, "x": placed.map(|placed| tidy(placed.x)), "y": placed.map(|placed| tidy(placed.y)), "side": placed.map(|placed| placed.side) });
            })
            .collect::<Vec<_>>(),
        "behaviours": part.behaviours.iter().map(|behaviour| behaviour.behaviour_type.as_str()).collect::<Vec<_>>(),
        "material": part.material.as_ref().map(|material| json!({ "kind": material.kind, "rollLengths": material.roll_lengths })),
        "price": part.price,
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::packs::load_folder;
    use std::path::Path;
    use yadori_core::PackLoadOrigin;

    fn packs() -> Vec<Pack> {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/core/tests/packs/core-sample");
        return vec![load_folder(PackLoadOrigin::Bundled, &folder).pack.unwrap()];
    }

    #[test]
    fn finds_by_words_in_any_order_and_filters() {
        let packs = packs();
        let found = search(&packs, &CatalogQuery { text: Some("12 battery".to_string()), ..CatalogQuery::default() });
        assert_eq!(found.total, 1);
        assert_eq!(found.parts[0]["id"], "core-sample/battery");
        assert!(found.parts[0]["ports"][0]["x"].is_number());
        assert!(found.parts[0]["ports"][0]["side"].is_string());
        assert!(found.parts[0]["shape"]["height"].is_number());
        assert_eq!(search(&packs, &CatalogQuery { text: Some("wormhole".to_string()), ..CatalogQuery::default() }).total, 0);
        assert_eq!(search(&packs, &CatalogQuery { port_kind: Some("dc-positive".to_string()), ..CatalogQuery::default() }).total, 1);
        assert_eq!(search(&packs, &CatalogQuery { material_kind: Some("cable".to_string()), ..CatalogQuery::default() }).total, 1);
    }

    #[test]
    fn pages_through_results() {
        let packs = packs();
        let first = search(&packs, &CatalogQuery { limit: Some(1), ..CatalogQuery::default() });
        assert_eq!(first.parts.len(), 1);
        assert_eq!(first.next_offset, Some(1));
        let last = search(&packs, &CatalogQuery { limit: Some(1), offset: Some(1), ..CatalogQuery::default() });
        assert_eq!(last.next_offset, None);
    }

    #[test]
    fn details_hold_the_definition_and_the_drawing() {
        let packs = packs();
        let found = details(&packs, "core-sample/battery").unwrap();
        assert!(found["svg"].as_str().unwrap().contains("<svg"));
        assert_eq!(found["definition"]["ports"][0]["id"], "positive");
        assert!(found["shape"]["width"].is_number());
        assert!(found["shape"]["ports"][0]["side"].is_string());
        assert!(details(&packs, "nope").is_none());
    }

    #[test]
    fn lists_what_can_connect() {
        let kinds = port_kinds(&packs());
        assert_eq!(kinds["kinds"][0]["id"], "dc-positive");
        assert_eq!(kinds["domains"][0]["analysis"], "electrical");
    }
}
