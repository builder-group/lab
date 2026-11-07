use super::art;
use super::part::{validate_part, PartHome};
use super::{parse_strict, Issues, ValidationCode, ValidationIssue};
use crate::analysis::{modules, Severity};
use crate::pack::{Domain, Pack, PackFile, PackFiles, PackManifest, PortKind, PortKindsFile, Rule, Table, PACK_FORMAT};
use crate::part::PartDefinition;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{BTreeMap, HashMap, HashSet};

/// One folder the host tried to load: the pack, or why it was rejected
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackLoad {
    pub origin: PackLoadOrigin,
    /// Where it came from, such as a folder or a URL
    pub location: String,
    pub pack: Option<Pack>,
    pub issues: Vec<ValidationIssue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum PackLoadOrigin {
    Bundled,
    User,
}

/// Turns the raw text of a pack's files into a validated pack
pub fn build_pack(files: &PackFiles) -> Result<Pack, Vec<ValidationIssue>> {
    return build_pack_in(files, PartHome::Pack);
}

/// The same for a pack in the person's own pack folder. It stays on this Mac, so its parts may embed the person's own
/// images, as a project does.
pub fn build_user_pack(files: &PackFiles) -> Result<Pack, Vec<ValidationIssue>> {
    return build_pack_in(files, PartHome::Project);
}

fn build_pack_in(files: &PackFiles, home: PartHome) -> Result<Pack, Vec<ValidationIssue>> {
    let mut issues = Issues::default();

    let manifest: Option<PackManifest> = parse_file(&files.pack, "pack.json", &mut issues);
    let port_kinds: Option<PortKindsFile> = parse_file(&files.port_kinds, "port-kinds.json", &mut issues);
    let parts: Vec<(&str, PartDefinition)> = parse_files(&files.parts, &mut issues);
    let tables: Vec<(&str, Table)> = parse_files(&files.tables, &mut issues);
    let rules: Vec<(&str, Rule)> = parse_files(&files.rules, &mut issues);

    let (Some(manifest), Some(port_kinds)) = (manifest, port_kinds) else {
        return Err(issues.0);
    };

    validate_manifest(&manifest, &mut issues);
    validate_port_kinds(&manifest, &port_kinds, &mut issues);

    let art: BTreeMap<String, String> = files.art.iter().map(|file| (file.path.clone(), file.text.clone())).collect();
    let local_kinds: HashSet<&str> = port_kinds.kinds.iter().map(|kind| kind.id.as_str()).collect();
    let mut part_ids = HashSet::new();
    for (path, part) in &parts {
        if !part_ids.insert(part.id.as_str()) {
            issues.add(ValidationCode::DuplicatePart, *path, format!("part `{}` appears twice", part.id));
        }
        validate_part(part, home, path, &mut issues);
        for (index, port) in part.ports.iter().enumerate() {
            if !local_kinds.contains(port.kind.as_str()) && manifest.requires.is_empty() {
                issues.add(ValidationCode::UnknownPortKind, format!("{path}.ports.{index}.kind"), format!("`{}` isn't in port-kinds.json and the pack requires no other pack", port.kind));
            }
        }
        validate_art(part, path, &art, &mut issues);
    }

    for (index, start) in port_kinds.own_part_starts.iter().enumerate() {
        if !part_ids.contains(start.part.as_str()) {
            issues.add(ValidationCode::UnknownPart, format!("port-kinds.json.ownPartStarts.{index}.part"), format!("`{}` isn't a part of this pack", start.part));
        }
    }

    let mut table_ids = HashSet::new();
    for (path, table) in &tables {
        if !table_ids.insert(table.id.as_str()) {
            issues.add(ValidationCode::DuplicateTable, *path, format!("table `{}` appears twice", table.id));
        }
        for (index, row) in table.rows.iter().enumerate() {
            if row.len() != table.columns.len() {
                issues.add(ValidationCode::TableRowWidth, format!("{path}.rows.{index}"), format!("has {} cells for {} columns", row.len(), table.columns.len()));
            }
        }
    }

    let mut rule_ids = HashSet::new();
    for (path, rule) in &rules {
        if !rule_ids.insert(rule.id.as_str()) {
            issues.add(ValidationCode::DuplicateRule, *path, format!("rule `{}` appears twice", rule.id));
        }
        validate_rule(rule, path, &table_ids, &mut issues);
    }

    issues.into_result()?;

    return Ok(Pack {
        manifest,
        domains: port_kinds.domains,
        port_kinds: port_kinds.kinds,
        facts: port_kinds.facts,
        tests: port_kinds.tests,
        search_words: port_kinds.search_words,
        passive_behaviours: port_kinds.passive_behaviours,
        catalog_groups: port_kinds.catalog_groups,
        flow_order: port_kinds.flow_order,
        catalog_notes: port_kinds.catalog_notes,
        material_kinds: port_kinds.material_kinds,
        own_part_starts: port_kinds.own_part_starts,
        parts: parts.into_iter().map(|(_, part)| part).collect(),
        tables: tables.into_iter().map(|(_, table)| table).collect(),
        rules: rules.into_iter().map(|(_, rule)| rule).collect(),
        art,
        guide: files.guide.iter().map(|file| (file.path.clone(), file.text.clone())).collect(),
    });
}

/// Checks packs against each other. The same kind or domain in two packs is fine when both say the same thing.
pub fn validate_catalog(packs: &[Pack]) -> Vec<ValidationIssue> {
    let mut issues = Issues::default();
    let mut kinds: HashMap<&str, &PortKind> = HashMap::new();
    let mut domains: HashMap<&str, &Domain> = HashMap::new();
    let mut pack_ids = HashSet::new();
    for pack in packs {
        let pack_id = &pack.manifest.id;
        if !pack_ids.insert(pack_id.as_str()) {
            issues.add(ValidationCode::CatalogConflict, pack_id.as_str(), format!("pack `{pack_id}` is loaded twice"));
        }
        for kind in &pack.port_kinds {
            if let Some(existing) = kinds.insert(kind.id.as_str(), kind) {
                if existing != kind {
                    issues.add(ValidationCode::CatalogConflict, format!("{pack_id}: port-kinds.json"), format!("port kind `{}` differs from an earlier pack", kind.id));
                }
            }
        }
        for domain in &pack.domains {
            if let Some(existing) = domains.insert(domain.id.as_str(), domain) {
                if existing != domain {
                    issues.add(ValidationCode::CatalogConflict, format!("{pack_id}: port-kinds.json"), format!("domain `{}` differs from an earlier pack", domain.id));
                }
            }
        }
    }
    return issues.0;
}

/// Keeps packs in order and rejects one that conflicts with those before it, so a user's pack can't redefine a bundled
/// port kind. Bundled packs come first.
pub fn settle_pack_loads(loads: Vec<PackLoad>) -> Vec<PackLoad> {
    let mut accepted: Vec<Pack> = Vec::new();
    return loads
        .into_iter()
        .map(|mut load| {
            let Some(pack) = load.pack.take() else {
                return load;
            };
            accepted.push(pack);
            let conflicts = validate_catalog(&accepted);
            if conflicts.is_empty() {
                load.pack = accepted.last().cloned();
            } else {
                accepted.pop();
                load.issues = conflicts;
            }
            return load;
        })
        .collect();
}

fn parse_file<T: serde::de::DeserializeOwned>(text: &str, path: &str, issues: &mut Issues) -> Option<T> {
    return match parse_strict::<T>(text, path) {
        Ok(value) => Some(value),
        Err(issue) => {
            issues.0.push(issue);
            None
        }
    };
}

fn parse_files<'a, T: serde::de::DeserializeOwned>(files: &'a [PackFile], issues: &mut Issues) -> Vec<(&'a str, T)> {
    return files.iter().filter_map(|file| parse_file(&file.text, &file.path, issues).map(|value| (file.path.as_str(), value))).collect();
}

fn validate_manifest(manifest: &PackManifest, issues: &mut Issues) {
    if manifest.format != PACK_FORMAT {
        issues.add(ValidationCode::UnsupportedFormat, "pack.json: format", format!("expected `{PACK_FORMAT}`, got `{}`", manifest.format));
    }
    let id = manifest.id.as_str();
    let is_id_valid = !id.is_empty() && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !is_id_valid {
        issues.add(ValidationCode::InvalidPackId, "pack.json: id", format!("`{id}` must use lowercase letters, digits and hyphens"));
    }
    let numbers: Vec<&str> = manifest.version.split('.').collect();
    let is_version_valid = numbers.len() == 3 && numbers.iter().all(|number| !number.is_empty() && number.chars().all(|c| c.is_ascii_digit()));
    if !is_version_valid {
        issues.add(ValidationCode::InvalidPackVersion, "pack.json: version", format!("`{}` must look like 1.2.3", manifest.version));
    }
    issues.text(&manifest.name, "pack.json: name");
    issues.text(&manifest.licence, "pack.json: licence");
}

fn validate_port_kinds(manifest: &PackManifest, file: &PortKindsFile, issues: &mut Issues) {
    let mut domain_ids = HashSet::new();
    for domain in &file.domains {
        issues.text(domain.id.as_str(), "port-kinds.json: domains.id");
        issues.text(&domain.name, format!("port-kinds.json: domains.{}.name", domain.id));
        if !domain_ids.insert(domain.id.as_str()) {
            issues.add(ValidationCode::DuplicateDomain, "port-kinds.json: domains", format!("domain `{}` appears twice", domain.id));
        }
    }
    let mut kind_ids = HashSet::new();
    for kind in &file.kinds {
        issues.text(kind.id.as_str(), "port-kinds.json: kinds.id");
        issues.text(&kind.name, format!("port-kinds.json: kinds.{}.name", kind.id));
        if !kind_ids.insert(kind.id.as_str()) {
            issues.add(ValidationCode::DuplicatePortKind, "port-kinds.json: kinds", format!("port kind `{}` appears twice", kind.id));
        }
    }
    let can_refer_outside = !manifest.requires.is_empty();
    for kind in &file.kinds {
        if !domain_ids.contains(kind.domain.as_str()) && !can_refer_outside {
            issues.add(ValidationCode::UnknownDomain, format!("port-kinds.json: kinds.{}.domain", kind.id), format!("domain `{}` isn't defined and the pack requires no other pack", kind.domain));
        }
        for other in &kind.connects_to {
            if !kind_ids.contains(other.as_str()) && !can_refer_outside {
                issues.add(ValidationCode::UnknownPortKind, format!("port-kinds.json: kinds.{}.connectsTo", kind.id), format!("`{other}` isn't defined and the pack requires no other pack"));
            }
        }
    }
}

fn validate_art(part: &PartDefinition, path: &str, art: &BTreeMap<String, String>, issues: &mut Issues) {
    let Some(art_path) = &part.art else {
        return;
    };
    let Some(svg) = art.get(art_path) else {
        issues.add(ValidationCode::ArtMissing, format!("{path}.art"), format!("`{art_path}` isn't in the pack"));
        return;
    };
    if let Some(problem) = art::unsafe_content(svg) {
        issues.add(ValidationCode::ArtUnsafe, art_path.as_str(), format!("the drawing {problem}"));
    }
    let Some(view_box) = art::view_box(svg) else {
        issues.add(ValidationCode::ArtViewBoxMismatch, art_path.as_str(), "the drawing has no readable viewBox");
        return;
    };
    // With no known size the drawing shows in a dashed box, so there's nothing to match yet
    let width = part.body.as_ref().and_then(|body| body.width.details()).map(|known| known.value.0);
    let height = part.body.as_ref().and_then(|body| body.height.details()).map(|known| known.value.0);
    let (Some(width), Some(height)) = (width, height) else {
        return;
    };
    let matches = view_box[0] == 0.0 && view_box[1] == 0.0 && (view_box[2] - width).abs() < 0.01 && (view_box[3] - height).abs() < 0.01;
    if !matches {
        issues.add(ValidationCode::ArtViewBoxMismatch, art_path.as_str(), format!("viewBox {view_box:?} doesn't match the body, expected 0 0 {width} {height}"));
    }
}

fn validate_rule(rule: &Rule, path: &str, table_ids: &HashSet<&str>, issues: &mut Issues) {
    issues.text(rule.id.as_str(), format!("{path}.id"));
    issues.text(&rule.source.title, format!("{path}.source.title"));
    issues.text(&rule.wording.title, format!("{path}.wording.title"));
    issues.text(&rule.wording.explanation, format!("{path}.wording.explanation"));
    issues.text(&rule.wording.not_verified, format!("{path}.wording.notVerified"));
    if rule.severity == Severity::NotVerified {
        issues.add(ValidationCode::RuleSeverityNotAllowed, format!("{path}.severity"), "`not-verified` is what a check answers when an input is missing, not a rule's severity");
    }
    if let Some(table) = &rule.table {
        if !table_ids.contains(table.as_str()) {
            issues.add(ValidationCode::UnknownTable, format!("{path}.table"), format!("table `{table}` isn't in this pack"));
        }
    }
    let Some(check_type) = modules::check_type(&rule.check_type) else {
        let known: Vec<&str> = modules::check_types().map(|check| check.id()).collect();
        issues.add(ValidationCode::UnknownRuleType, format!("{path}.type"), format!("`{}` needs a newer core. Known types: {}", rule.check_type, known.join(", ")));
        return;
    };
    for problem in check_type.validate_rule(rule) {
        issues.add(ValidationCode::RuleParams, format!("{path}.params"), problem);
    }
}
