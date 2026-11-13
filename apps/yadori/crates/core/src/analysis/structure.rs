//! What holds for any kind of connection: port kind compatibility, and saying what wasn't analysed. Knows nothing about
//! particular domains.

use super::graph::{Connection, ConnectionVia};
use super::modules::{self, built_in_finding, check_params, AnalysisModule, BehaviourSpec, CheckType, ModuleOutput, ModuleResults};
use super::{guide_id_of, AnalysisContext, Finding, NotConnected, NotConnectedPort, NotCovered, Severity, Working, WorkingValue};
use crate::ids::{DomainId, PlacementId, RunId};
use crate::project::PortRef;
use crate::pack::{Domain, PortKind, Rule};
use crate::part::Port;
use crate::project::LengthStatus;
use std::collections::{BTreeMap, BTreeSet};

pub struct Structure;
pub static MODULE: Structure = Structure;

pub struct PortKindCompatibility;
pub const PORT_KIND_COMPATIBILITY: &str = "port-kind-compatibility";

/// A connection's material says what it carries, and what's at the connection's ends isn't that
pub struct MaterialCarries;
pub const MATERIAL_CARRIES: &str = "material-carries";

/// A notice for a domain nothing analyses, such as having gas work inspected. It answers "not verified" once per project.
pub struct DomainNotice;
pub const DOMAIN_NOTICE: &str = "domain-notice";

/// A line for the list of what the checks don't cover. It gives no finding.
pub struct NotCoveredLine;
pub const NOT_COVERED: &str = "not-covered";

/// From a part of one behaviour, along one kind of port, everything that takes it has to come through a part of another
pub struct RequiredBetween;
pub const REQUIRED_BETWEEN: &str = "required-between";

impl AnalysisModule for Structure {
    fn id(&self) -> &'static str {
        return "structure";
    }

    fn check_types(&self) -> &'static [&'static dyn CheckType] {
        return &[&PortKindCompatibility, &MaterialCarries, &DomainNotice, &NotCoveredLine, &RequiredBetween];
    }

    fn behaviours(&self) -> &'static [BehaviourSpec] {
        return &[];
    }

    fn run<'a>(&self, cx: &AnalysisContext<'a>, output: &mut ModuleOutput) {
        check_rule_loaded(cx, output);
        domains_without_module(cx, output);
        behaviours_without_module(cx, output);
        measurements_on_dashed_boxes(cx, output);
    }
}

/// Domains of the ports on placed parts, whichever pack defines them
pub fn domains_in_use<'a>(cx: &AnalysisContext<'a>) -> Vec<&'a Domain> {
    let mut domains: BTreeMap<&DomainId, &'a Domain> = BTreeMap::new();
    for (_, definition) in cx.placed_parts() {
        for port in &definition.ports {
            let Some(kind) = cx.catalog.port_kind(&port.kind) else {
                continue;
            };
            if let Some(domain) = cx.catalog.domain(&kind.domain) {
                domains.insert(&domain.id, domain);
            }
        }
    }
    return domains.into_values().collect();
}

fn check_rule_loaded(cx: &AnalysisContext, output: &mut ModuleOutput) {
    let has_connections = !cx.graph.connections().is_empty();
    let has_rule = cx.catalog.rules().any(|rule| rule.check_type == PORT_KIND_COMPATIBILITY);
    if has_connections && !has_rule {
        output.findings.push(built_in_finding(
            format!("core.check-not-loaded:{PORT_KIND_COMPATIBILITY}"),
            "core.check-not-loaded",
            Severity::NotVerified,
            "Connections were not checked for port compatibility".to_string(),
            "No loaded pack has a rule for this check.".to_string(),
        ));
    }
}

fn domains_without_module(cx: &AnalysisContext, output: &mut ModuleOutput) {
    // A domain a notice speaks for has said it, and a line for all of a domain says it in the list of what's not covered
    let mut spoken_for: BTreeSet<&str> = cx.catalog.rules().filter(|rule| rule.check_type == DOMAIN_NOTICE).flat_map(|rule| text_list(rule, "domains")).collect();
    spoken_for.extend(cx.catalog.rules().filter(|rule| rule.check_type == NOT_COVERED && rule.params.contains_key("wholeDomain")).filter_map(|rule| rule.params.get("domain").and_then(|value| value.as_text())));
    let domains: Vec<_> = domains_in_use(cx).into_iter().filter(|domain| domain.analysis.as_deref().and_then(modules::module).is_none() && !spoken_for.contains(domain.id.as_str())).collect();
    if domains.is_empty() {
        return;
    }
    // The same sentence for each would say one thing several times, so it names them together
    let ids: Vec<String> = domains.iter().map(|domain| domain.id.to_string()).collect();
    let names: Vec<&str> = domains.iter().map(|domain| domain.name.as_str()).collect();
    let verb = if names.len() == 1 { "is" } else { "are" };
    output.findings.push(built_in_finding(
        format!("core.domain-not-analysed:{}", ids.join("+")),
        "core.domain-not-analysed",
        Severity::NotVerified,
        format!("{} {verb} not analysed", names.join(", ")),
        "Parts and connections in these domains count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.".to_string(),
    ));
}

fn behaviours_without_module(cx: &AnalysisContext, output: &mut ModuleOutput) {
    let mut by_behaviour: std::collections::BTreeMap<&str, Vec<&crate::ids::PartId>> = std::collections::BTreeMap::new();
    // A rule that follows a behaviour knows it, whichever module has it
    let read_by_a_rule: std::collections::BTreeSet<&str> = cx.catalog.rules().filter(|rule| rule.check_type == REQUIRED_BETWEEN).flat_map(|rule| ["from", "through", "reads"].into_iter().flat_map(|name| text_list(rule, name))).collect();
    for (part_id, part) in &cx.project.parts {
        for behaviour in &part.definition.behaviours {
            if modules::behaviour_spec(&behaviour.behaviour_type).is_none() && !read_by_a_rule.contains(behaviour.behaviour_type.as_str()) {
                by_behaviour.entry(&behaviour.behaviour_type).or_default().push(part_id);
            }
        }
    }
    for (behaviour_type, part_ids) in by_behaviour {
        let names: Vec<&str> = part_ids.iter().filter_map(|id| cx.project.parts.get(*id)).map(|part| part.definition.name.as_str()).collect();
        let mut finding = built_in_finding(
            format!("core.behaviour-not-analysed:{behaviour_type}"),
            "core.behaviour-not-analysed",
            Severity::NotVerified,
            format!("{} has a behaviour that is not analysed", names.join(", ")),
            format!("This version of Yadori doesn't know the behaviour `{behaviour_type}`."),
        );
        finding.placement_ids = cx.project.placements.iter().filter(|(_, placement)| part_ids.contains(&&placement.part_id)).map(|(id, _)| id.clone()).collect();
        output.findings.push(finding);
    }
}

/// A dashed box never passes as real scale, so a length drawn to one measures nothing. A confirmed length is a
/// person's measurement and stands.
fn measurements_on_dashed_boxes(cx: &AnalysisContext, output: &mut ModuleOutput) {
    for (id, run) in &cx.project.runs {
        if run.length.status != LengthStatus::Drawn || run.length.metres.is_none() {
            continue;
        }
        let mut touched: Vec<PlacementId> = run.conductors.iter().flat_map(|conductor| [&conductor.a.placement_id, &conductor.b.placement_id]).filter(|placement_id| !cx.is_true_scale(placement_id)).cloned().collect();
        touched.sort();
        touched.dedup();
        if touched.is_empty() {
            continue;
        }
        let mut finding = built_in_finding(
            format!("core.measurement-not-true-scale:{id}"),
            "core.measurement-not-true-scale",
            Severity::NotVerified,
            "A drawn length touches a part of unknown size".to_string(),
            "The part isn't drawn at real scale, so this length is only an estimate until it is confirmed.".to_string(),
        );
        finding.run_ids.push(id.clone());
        finding.placement_ids = touched;
        output.findings.push(finding);
    }
}

/// Two connections between the same two ports are one problem, with one key, naming both
fn push_once(findings: &mut Vec<Finding>, finding: Finding) {
    match findings.iter_mut().find(|other| other.instance_key == finding.instance_key) {
        Some(other) => {
            for run_id in finding.run_ids {
                if !other.run_ids.contains(&run_id) {
                    other.run_ids.push(run_id);
                }
            }
        }
        None => findings.push(finding),
    }
}

impl CheckType for PortKindCompatibility {
    fn id(&self) -> &'static str {
        return PORT_KIND_COMPATIBILITY;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        let mut problems = Vec::new();
        if !rule.params.is_empty() {
            problems.push("this check type takes no params".to_string());
        }
        if rule.table.is_some() {
            problems.push("this check type takes no table".to_string());
        }
        return problems;
    }

    fn run(&self, rule: &Rule, cx: &AnalysisContext, _results: &ModuleResults, findings: &mut Vec<Finding>) {
        for connection in cx.graph.connections() {
            let a = cx.port(&connection.a);
            let b = cx.port(&connection.b);
            let kind_a = a.and_then(|port| cx.catalog.port_kind(&port.kind));
            let kind_b = b.and_then(|port| cx.catalog.port_kind(&port.kind));
            let name = |port: Option<&crate::part::Port>| port.map(|port| port.name.clone()).unwrap_or_else(|| "?".to_string());
            let names = [("portA", name(a)), ("portB", name(b))];

            let (Some(kind_a), Some(kind_b)) = (kind_a, kind_b) else {
                let inputs = vec![kind_input("kind of port A", a.map(|port| port.kind.as_str()), kind_a), kind_input("kind of port B", b.map(|port| port.kind.as_str()), kind_b)];
                push_once(findings, finding(rule, connection, Severity::NotVerified, render(&rule.wording.not_verified, &names), inputs, "A port kind isn't in any loaded pack, so the connection can't be compared."));
                continue;
            };

            if !cx.catalog.kinds_connect(kind_a, kind_b) {
                let inputs = vec![WorkingValue::text("kind of port A", kind_a.name.clone()), WorkingValue::text("kind of port B", kind_b.name.clone())];
                push_once(findings, finding(rule, connection, rule.severity, render(&rule.wording.explanation, &names), inputs, "Neither port kind lists the other in `connectsTo`."));
            }
        }
    }
}

impl CheckType for MaterialCarries {
    fn id(&self) -> &'static str {
        return MATERIAL_CARRIES;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, &[], &[]);
    }

    /// The app and its commands refuse this, so it only reads on a file that was written some other way
    fn run(&self, rule: &Rule, cx: &AnalysisContext, _results: &ModuleResults, findings: &mut Vec<Finding>) {
        for (run_id, run) in &cx.project.runs {
            let Some(material) = run.material_id.as_ref().and_then(|id| cx.project.parts.get(id)).and_then(|part| part.definition.material.as_ref().map(|material| (part.definition.name.as_str(), material))) else {
                continue;
            };
            let Some(carries) = crate::fact::value_of(&material.1.facts, "carries").and_then(crate::fact::FactValue::as_list) else {
                continue;
            };
            let kinds: BTreeSet<&str> = run.conductors.iter().flat_map(|conductor| [&conductor.a, &conductor.b]).filter_map(|end| cx.port(end)).map(|port| port.kind.as_str()).filter(|kind| !carries.iter().any(|item| item.as_text() == Some(*kind))).collect();
            if kinds.is_empty() {
                continue;
            }
            let names: Vec<String> = kinds.iter().map(|kind| cx.catalog.port_kind(&crate::ids::PortKindId::new(*kind)).map_or_else(|| (*kind).to_string(), |one| one.name.clone())).collect();
            let summary = render(&rule.wording.explanation, &[("material", material.0.to_string()), ("kind", names.join(" and "))]);
            let working = Working {
                inputs: vec![WorkingValue::text("material", material.0), WorkingValue::text("at its ends", names.join(", "))],
                method: "A material says which kinds of connection it carries, and these ends aren't one of them.".to_string(),
                ..Working::default()
            };
            let fix = super::Fix {
                label: "Back to undecided".to_string(),
                commands: vec![super::FixCommand { name: "run.setMaterial".to_string(), input: BTreeMap::from([("id".to_string(), super::remedies::text_value(run_id.as_str())), ("materialId".to_string(), None)]) }],
            };
            findings.push(Finding::of_rule(rule, run_id.as_str(), rule.severity, summary, working).on_run(run_id).with_fix(Some(fix)));
        }
    }
}

impl CheckType for DomainNotice {
    fn id(&self) -> &'static str {
        return DOMAIN_NOTICE;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, &["domains"], &[]);
    }

    fn run(&self, rule: &Rule, cx: &AnalysisContext, _results: &ModuleResults, findings: &mut Vec<Finding>) {
        let named: Vec<&str> = rule.params.get("domains").and_then(|value| value.as_list()).map(|list| list.iter().filter_map(|item| item.as_text()).collect()).unwrap_or_default();
        let in_use: Vec<String> = domains_in_use(cx).into_iter().filter(|domain| named.contains(&domain.id.as_str())).map(|domain| domain.name.clone()).collect();
        if in_use.is_empty() {
            return;
        }
        let working = Working {
            inputs: vec![WorkingValue::text("connections found", in_use.join(", "))],
            method: "No analysis module checks these connections, so nothing about them is verified.".to_string(),
            ..Working::default()
        };
        let mut finding = Finding::of_rule(rule, "notice", Severity::NotVerified, render(&rule.wording.explanation, &[("domains", in_use.join(" and "))]), working);
        // This one says what isn't looked at, so its title stands as written
        finding.title = rule.wording.title.clone();
        findings.push(finding);
    }
}

fn text_list<'r>(rule: &'r Rule, name: &str) -> Vec<&'r str> {
    return rule.params.get(name).and_then(|value| value.as_list()).map(|list| list.iter().filter_map(|item| item.as_text()).collect()).unwrap_or_default();
}

impl CheckType for RequiredBetween {
    fn id(&self) -> &'static str {
        return REQUIRED_BETWEEN;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, &["from", "through", "portKind"], &["reads"]);
    }

    /// Follows the connections of one port kind out from each part named in `from`. A part in `through` ends that way, as it
    /// answers for what's past it. A part with no further port of that kind is what the kind ends up in, and it's a finding.
    fn run(&self, rule: &Rule, cx: &AnalysisContext, _results: &ModuleResults, findings: &mut Vec<Finding>) {
        let from = text_list(rule, "from");
        let through = text_list(rule, "through");
        let Some(kind) = rule.params.get("portKind").and_then(|value| value.as_text()) else {
            return;
        };
        let has_behaviour = |placement: &PlacementId, names: &[&str]| cx.definition_of(placement).is_some_and(|definition| definition.behaviours.iter().any(|behaviour| names.contains(&behaviour.behaviour_type.as_str())));
        let ports_of = |placement: &PlacementId| -> Vec<PortRef> { cx.definition_of(placement).map(|definition| definition.ports.iter().filter(|port| port.kind.as_str() == kind).map(|port| PortRef { placement_id: placement.clone(), port_id: port.id.clone() }).collect()).unwrap_or_default() };
        for (source, _) in cx.project.placements.iter().filter(|(id, _)| has_behaviour(id, &from)) {
            let mut seen: BTreeSet<&PlacementId> = BTreeSet::from([source]);
            let mut pending = ports_of(source);
            let mut ends: BTreeSet<PlacementId> = BTreeSet::new();
            while let Some(port) = pending.pop() {
                for next in cx.graph.neighbours(&port) {
                    let Some((placement, _)) = cx.project.placements.get_key_value(&next.placement_id) else {
                        continue;
                    };
                    if !seen.insert(placement) || has_behaviour(placement, &through) || has_behaviour(placement, &from) {
                        continue;
                    }
                    let onward: Vec<PortRef> = ports_of(placement).into_iter().filter(|other| other != next).collect();
                    if onward.is_empty() {
                        ends.insert(placement.clone());
                    }
                    pending.extend(onward);
                }
            }
            let source_name = cx.definition_of(source).map_or("", |definition| definition.name.as_str());
            for end in ends {
                let name = cx.definition_of(&end).map_or("", |definition| definition.name.as_str());
                let working = Working {
                    inputs: vec![WorkingValue::text("fed from", source_name), WorkingValue::text("reaches", name)],
                    method: "Following the connections out from this part reaches this one without passing the part the rule asks for.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", name.to_string()), ("source", source_name.to_string())]);
                findings.push(Finding::of_rule(rule, &format!("{source}:{end}"), rule.severity, summary, working).on_placement(&end).on_placement(source));
            }
        }
    }
}

impl CheckType for NotCoveredLine {
    fn id(&self) -> &'static str {
        return NOT_COVERED;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, &["what", "standard"], &["domain", "wholeDomain"]);
    }

    fn run(&self, _rule: &Rule, _cx: &AnalysisContext, _results: &ModuleResults, _findings: &mut Vec<Finding>) {}
}

/// What isn't connected yet, across every domain. A part with nothing on it is listed whole. A part in use lists the terminals
/// nothing is on yet, by what the module that reads them says makes a terminal. On a part with an analysed side, the ports of a
/// domain nothing analyses stay out of it, as a data port is usually optional.
pub fn not_connected(cx: &AnalysisContext) -> Vec<NotConnected> {
    let mut list = Vec::new();
    let domain_of = |port: &Port| cx.catalog.port_kind(&port.kind).and_then(|kind| cx.catalog.domain(&kind.domain));
    let module_of = |port: &Port| domain_of(port).and_then(|domain| domain.analysis.as_deref()).and_then(modules::module);
    for (placement_id, placement) in &cx.project.placements {
        let Some(part) = cx.project.parts.get(&placement.part_id) else {
            continue;
        };
        let ports = &part.definition.ports;
        let is_connected = |port: &Port| !cx.graph.neighbours(&PortRef { placement_id: placement_id.clone(), port_id: port.id.clone() }).is_empty();
        let role_of = |port: &Port| -> Option<(String, usize)> {
            return match module_of(port) {
                Some(module) => module.connection_role(&part.definition.behaviours, port),
                None => Some((port.id.to_string(), 1)),
            };
        };
        let is_whole_part = !ports.is_empty() && !ports.iter().any(is_connected);
        let has_analysed_side = ports.iter().any(|port| module_of(port).is_some());
        let considered: Vec<&Port> = ports.iter().filter(|port| is_whole_part || !has_analysed_side || module_of(port).is_some()).collect();
        // Ports of one role, in the order the part lists them
        let mut roles: Vec<(String, usize, Vec<&Port>)> = Vec::new();
        for &port in &considered {
            let Some((role, need)) = role_of(port) else {
                continue;
            };
            match roles.iter_mut().find(|(name, _, _)| *name == role) {
                Some((_, _, members)) => members.push(port),
                None => roles.push((role, need, vec![port])),
            }
        }
        let mut free: Vec<NotConnectedPort> = Vec::new();
        for (_, need, members) in roles {
            let connected = members.iter().filter(|port| is_connected(port)).count();
            if connected < need.min(members.len()) {
                free.extend(members.iter().filter(|port| !is_connected(port)).map(|port| NotConnectedPort { port_id: port.id.clone(), name: port.name.clone() }));
            }
        }
        if !free.is_empty() {
            list.push(NotConnected { placement_id: placement_id.clone(), part_name: part.definition.name.clone(), is_whole_part, ports: free });
        }
    }
    return list;
}

/// The lines for the domains this project uses, plus those that name no domain
pub fn not_covered(cx: &AnalysisContext) -> Vec<NotCovered> {
    let domains = domains_in_use(cx);
    let mut lines = Vec::new();
    for rule in cx.catalog.rules().filter(|rule| rule.check_type == NOT_COVERED) {
        let text = |name: &str| rule.params.get(name).and_then(|value| value.as_text()).map(str::to_string);
        let domain = text("domain").map(DomainId::new);
        let applies = match &domain {
            Some(id) => domains.iter().any(|in_use| &in_use.id == id),
            None => true,
        };
        if applies {
            lines.push(NotCovered {
                id: rule.id.clone(),
                what: text("what").unwrap_or_default(),
                standard: text("standard").unwrap_or_default(),
                domain,
                guide_id: text("guideId"),
                source: rule.source.clone(),
            });
        }
    }
    return lines;
}

fn kind_input(name: &str, id: Option<&str>, kind: Option<&PortKind>) -> WorkingValue {
    return match (id, kind) {
        (_, Some(kind)) => WorkingValue::text(name, kind.name.clone()),
        (Some(id), None) => WorkingValue::text(name, format!("{id} (not in any loaded pack)")),
        (None, None) => WorkingValue::unknown(name),
    };
}

fn finding(rule: &Rule, connection: &Connection, severity: Severity, summary: String, inputs: Vec<WorkingValue>, method: &str) -> Finding {
    let run_ids: Vec<RunId> = match &connection.via {
        ConnectionVia::Run(id) => vec![id.clone()],
        ConnectionVia::Joint(_) => Vec::new(),
    };
    return Finding {
        rule_id: rule.id.clone(),
        instance_key: format!("{}:{}", rule.id, connection.key()),
        severity,
        danger: rule.danger.unwrap_or_default(),
        title: rule.wording.title.clone(),
        summary,
        working: Working {
            inputs,
            method: method.to_string(),
            ..Working::default()
        },
        source: Some(rule.source.clone()),
        guide_id: Some(guide_id_of(rule)),
        placement_ids: vec![connection.a.placement_id.clone(), connection.b.placement_id.clone()],
        run_ids,
        fix: None,
        choices: Vec::new(),
        to_do: if severity == Severity::NotVerified { None } else { rule.wording.to_do.clone() },
        is_dismissed: false,
        dismissal: None,
        reopened: None,
        consequence_of: None,
        missing: Vec::new(),
        starts_network_fault: false,
    };
}

/// What a generic `required-between` finding asks for, put on the way from what it starts at to what it reaches
pub fn attach_remedies(cx: &AnalysisContext, findings: &mut [Finding]) {
    let rules: BTreeMap<&crate::ids::RuleId, &Rule> = cx.catalog.rules().filter(|rule| rule.check_type == REQUIRED_BETWEEN).map(|rule| (&rule.id, rule)).collect();
    for finding in findings.iter_mut().filter(|finding| finding.severity != Severity::NotVerified) {
        let Some(&rule) = rules.get(&finding.rule_id) else {
            continue;
        };
        let ([end, source], Some(kind)) = (finding.placement_ids.as_slice(), rule.params.get("portKind").and_then(|value| value.as_text())) else {
            continue;
        };
        let through = super::remedies::text_list(rule, "through");
        let way = super::remedies::way_between(cx, source, end, kind);
        let Some((run_id, is_a_to_b)) = way.iter().find(|(run_id, is_a_to_b)| !super::remedies::candidates(cx, |definition| super::remedies::behaviour_named(definition, &through).is_some() && super::remedies::fits_between(cx, definition, run_id, *is_a_to_b)).is_empty()) else {
            continue;
        };
        let parts = super::remedies::candidates(cx, |definition| super::remedies::behaviour_named(definition, &through).is_some() && super::remedies::fits_between(cx, definition, run_id, *is_a_to_b));
        let fixes = parts.iter().take(4).filter_map(|candidate| super::remedies::insert_fix(cx, candidate, run_id, *is_a_to_b)).collect();
        super::remedies::set_fixes(finding, fixes);
    }
}

/// Fills `{name}` placeholders in a rule's wording
pub fn render(wording: &str, values: &[(&str, String)]) -> String {
    let mut text = wording.to_string();
    for (name, value) in values {
        text = text.replace(&format!("{{{name}}}"), value);
    }
    return text;
}
