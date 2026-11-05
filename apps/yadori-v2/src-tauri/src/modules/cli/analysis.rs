//! `yadori suggest`, `simulate` and `materials`: the same answers the MCP tools give, in words for a person or as JSON

use super::{asked_for_help, fact_text, load_packs, parse_args, parse_with, print_json, read_project, usage, MATERIALS_HELP, SIMULATE_HELP, SUGGEST_HELP};
use crate::modules::mcp::read_tools::{self, NOT_A_SAFETY_STATEMENT};
use serde_json::{json, Value};
use yadori_core::analysis::materials::Materials;
use yadori_core::analysis::{Flows, Suggestion};
use yadori_core::analyze;

pub fn suggest(args: &[String]) -> i32 {
    if asked_for_help(args, SUGGEST_HELP) {
        return 0;
    }
    let Some((positional, is_json)) = parse_args(args) else {
        return usage();
    };
    let [file] = positional[..] else {
        return usage();
    };
    let project = match read_project(file, is_json) {
        Ok(project) => project,
        Err(code) => return code,
    };
    let analysis = analyze(&project, &load_packs());
    if is_json {
        print_json(&json!({ "suggestions": analysis.suggestions, "notice": NOT_A_SAFETY_STATEMENT }));
    } else {
        print_suggestions(&analysis.suggestions);
    }
    return 0;
}

fn print_suggestions(suggestions: &[Suggestion]) {
    for suggestion in suggestions {
        let target = suggestion.run_id.as_ref().map(ToString::to_string).or_else(|| suggestion.placement_id.as_ref().map(ToString::to_string)).unwrap_or_else(|| "the project".to_string());
        let hand_picked = if suggestion.is_hand_picked { " (a value was picked by hand, and stays)" } else { "" };
        println!("{target}: {} {}{hand_picked}", suggestion.kind, fact_text(&suggestion.value));
        if !suggestion.working.method.is_empty() {
            println!("  {}", suggestion.working.method);
        }
    }
    if suggestions.is_empty() {
        println!("No suggestions.");
    }
    println!("{NOT_A_SAFETY_STATEMENT}");
}

pub fn simulate(args: &[String]) -> i32 {
    if asked_for_help(args, SIMULATE_HELP) {
        return 0;
    }
    let Some(parsed) = parse_with(args, &["--all-on"], &["--on", "--off"]) else {
        return usage();
    };
    let [file] = parsed.positional[..] else {
        return usage();
    };
    let project = match read_project(file, parsed.is_json) {
        Ok(project) => project,
        Err(code) => return code,
    };

    let ids = |name: &str| -> Value {
        return parsed.value(name).map_or(json!([]), |value| json!(value.split(',').map(str::trim).filter(|id| !id.is_empty()).collect::<Vec<_>>()));
    };
    let arguments = json!({ "on": ids("--on"), "off": ids("--off"), "isAllOn": parsed.has("--all-on"), "limit": 500 });
    let packs = load_packs();
    let answer = match read_tools::simulate(&project, &packs, &arguments) {
        Ok(answer) => answer,
        Err(message) => {
            eprintln!("{message}");
            return 2;
        }
    };
    if parsed.is_json {
        print_json(&answer);
        return 0;
    }

    let mut trial = project.clone();
    trial.scenario.on = serde_json::from_value(answer["scenario"]["on"].clone()).unwrap_or_default();
    print_flows(&analyze(&trial, &packs).flows, trial.scenario.on.len());
    return 0;
}

fn print_flows(flows: &Flows, on_count: usize) {
    println!("{on_count} switched on");
    for reading in &flows.runs {
        println!("  {}: {} {}", reading.run_id, reading.name, fact_text(&reading.value));
    }
    for reading in &flows.ports {
        println!("  {} {}: {} {}", reading.port.placement_id, reading.port.port_id, reading.name, fact_text(&reading.value));
    }
    for device in &flows.devices {
        println!("  {}: {} {}", device.placement_id, device.behaviour_type, device.state);
    }
    if flows.runs.is_empty() && flows.ports.is_empty() && flows.devices.is_empty() {
        println!("  Nothing to report. A kind of connection with no analysis has no readings.");
    }
    println!("{NOT_A_SAFETY_STATEMENT}");
}

pub fn materials(args: &[String]) -> i32 {
    if asked_for_help(args, MATERIALS_HELP) {
        return 0;
    }
    let Some((positional, is_json)) = parse_args(args) else {
        return usage();
    };
    let [file] = positional[..] else {
        return usage();
    };
    let project = match read_project(file, is_json) {
        Ok(project) => project,
        Err(code) => return code,
    };
    let analysis = analyze(&project, &load_packs());
    if is_json {
        print_json(&json!({ "materials": analysis.materials, "budget": analysis.budget }));
        return 0;
    }
    print_materials(&analysis.materials);
    for total in &analysis.budget.totals {
        let completeness = if analysis.budget.is_complete { "" } else { ", and the total is incomplete" };
        println!("Budget: {:.2} {} known, {:.2} bought{completeness}", total.known, total.currency, total.bought);
    }
    if analysis.budget.totals.is_empty() {
        println!("Budget: no known prices");
    }
    return 0;
}

fn print_materials(materials: &Materials) {
    for line in &materials.lines {
        let unit = serde_json::to_value(line.unit).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default();
        let status = serde_json::to_value(line.status).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default();
        let qualifier = if !line.is_quantity_complete {
            " at least"
        } else if line.is_estimate {
            " about"
        } else {
            ""
        };
        let price = line.unit_price.as_ref().map_or_else(|| "no price".to_string(), |price| format!("{:.2} {} per {unit}", price.amount, price.currency));
        let amount_unit = if unit == "piece" && line.quantity != 1.0 { "pieces" } else { unit.as_str() };
        let rolls = match line.rolls {
            0 => String::new(),
            1 => " on 1 roll".to_string(),
            many => format!(" on {many} rolls"),
        };
        println!("{}:{qualifier} {} {amount_unit}{rolls}, {status}, {price}", line.name, line.quantity);
    }
    if materials.lines.is_empty() {
        println!("The parts list is empty.");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/example-van.yadori");

    fn strings(items: &[&str]) -> Vec<String> {
        return items.iter().map(ToString::to_string).collect();
    }

    #[test]
    fn suggest_simulate_and_materials_run_on_a_file_in_both_forms() {
        for args in [[SAMPLE].as_slice(), [SAMPLE, "--json"].as_slice()] {
            assert_eq!(suggest(&strings(args)), 0);
            assert_eq!(simulate(&strings(args)), 0);
            assert_eq!(materials(&strings(args)), 0);
        }
    }

    #[test]
    fn simulate_tries_a_scenario_and_names_a_placement_it_doesnt_know() {
        assert_eq!(simulate(&strings(&[SAMPLE, "--all-on", "--json"])), 0);
        assert_eq!(simulate(&strings(&[SAMPLE, "--on", "no-such-placement"])), 2);
    }

    #[test]
    fn they_cant_run_without_a_good_file() {
        for run in [suggest, simulate, materials] {
            assert_eq!(run(&strings(&[])), 2);
            assert_eq!(run(&strings(&["/no/such.yadori"])), 2);
            assert_eq!(run(&strings(&[SAMPLE, "--nope"])), 2);
        }
    }
}
