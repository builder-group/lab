//! The worked examples of the sizing method, each derived by hand or from the formulas. `strict` is the method with
//! 2.5 % as the target on every circuit class. `default` is what the pack ships: general wiring and DC-DC inputs aim at
//! 0.8 V, and 2.5 % stays as advice beside it. Only `suggested` and what follows from it may differ between the two.

mod common;

use common::*;
use yadori_core::analysis::electrical::sizing::*;

fn data() -> SizingData {
    let pack = electrical_pack();
    let catalog = yadori_core::Catalog::new(std::slice::from_ref(&pack));
    let rule = pack.rules.iter().find(|rule| rule.check_type == "cable-sizing").unwrap();
    return SizingData::from_rule(rule, &catalog).unwrap();
}

/// The method before the choice on general wiring: 2.5 % is the target everywhere
fn strict() -> SizingData {
    let mut data = data();
    for (_, limit) in &mut data.drop_limits {
        limit.target = limit.advisory;
    }
    return data;
}

const F: Installation = Installation::FreeAir;
const S: Installation = Installation::OnSurface;
const E: Installation = Installation::Enclosed;

fn cable(max_temperature: f64) -> Option<CableInput> {
    return Some(CableInput {
        max_temperature: Some(max_temperature),
        ..CableInput::default()
    });
}

fn circuit(class: CircuitClass, voltage: f64, ib: f64, ivd: f64, length: f64, installation: Installation, max_temperature: f64, family: &str) -> CircuitInput {
    return CircuitInput {
        class: Some(class),
        nominal_voltage: Some(voltage),
        ib: Some(ib),
        ivd: Some(ivd),
        length: Some(length),
        installation: Some(installation),
        ambient: Some(40.0),
        circuits: Some(1),
        cable: cable(max_temperature),
        fuse_family: Some(family.to_string()),
        ..CircuitInput::default()
    };
}

fn row(max_length: f64, area: f64) -> DeviceCableRow {
    return DeviceCableRow { max_length, area, parallel: 1 };
}

#[track_caller]
fn close(actual: f64, expected: f64, tolerance: f64) {
    assert!((actual - expected).abs() <= tolerance, "expected {expected}, got {actual}");
}

fn suggested(result: &CircuitSizing) -> f64 {
    return result.suggested.unwrap().0;
}

fn minimum(result: &CircuitSizing) -> f64 {
    return result.minimum_size.unwrap().0;
}

fn rating(result: &CircuitSizing) -> f64 {
    return result.fuse.as_ref().unwrap().rating.0;
}

fn drop(result: &CircuitSizing) -> f64 {
    return result.values.as_ref().unwrap().voltage_drop.unwrap().0;
}

fn drop_at_minimum(result: &CircuitSizing) -> f64 {
    return result.values.as_ref().unwrap().voltage_drop_at_minimum_size.unwrap().0;
}

#[track_caller]
fn deciding(result: &CircuitSizing, expected: &[SizingTest]) {
    let mut actual = result.deciding.clone();
    actual.sort();
    let mut expected = expected.to_vec();
    expected.sort();
    assert_eq!(actual, expected);
}

fn statuses(result: &CircuitSizing) -> &SizingStatuses {
    return result.statuses.as_ref().unwrap();
}

use SizingTest::{Coordination, Current, DeviceMinimum, VoltageDropTarget};

fn e01() -> CircuitInput {
    let ib = 2400.0 / (0.94 * 19.0);
    let ivd = 2400.0 / (0.94 * 24.0);
    let mut input = circuit(CircuitClass::Main, 24.0, ib, ivd, 2.0, F, 90.0, "class-t");
    input.i_peak = Some(5500.0 / (0.94 * 19.0));
    input.is_lithium = true;
    input.device.fuse_value = Some(300.0);
    input.device.cable_table = vec![row(5.0, 50.0)];
    input.device.maker_pair = Some((300.0, 50.0, 1));
    input.device.required_insulation = Some(90.0);
    return input;
}

#[test]
fn e01_24v_inverter_engine_gives_70_and_200_a_where_the_maker_says_50_and_300_a() {
    let result = size_circuit(&e01(), &strict());
    close(result.values.as_ref().unwrap().ib.0, 134.4, 0.05);
    close(result.values.as_ref().unwrap().ivd.0, 106.4, 0.05);
    close(result.values.as_ref().unwrap().i_peak.unwrap().0, 308.0, 0.5);
    close(result.values.as_ref().unwrap().f_t.0, 0.913, 0.001);
    assert_eq!(suggested(&result), 70.0);
    assert_eq!(minimum(&result), 70.0);
    assert_eq!(rating(&result), 200.0);
    assert_eq!(result.fuse.as_ref().unwrap().family, "class-t");
    deciding(&result, &[Coordination]);
    close(drop(&result), 0.159, 0.001);
    assert!(result.has_flag("below-maker-value"));
    assert!(result.has_flag("maker-pair-fails-coordination"));
    assert_eq!(statuses(&result).interrupt, CheckAnswer::NotVerified);
    assert_eq!(statuses(&result).surge, CheckAnswer::NotVerified);
    assert_eq!(result.test_size(Current), Some(50.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(25.0));
    assert_eq!(result.test_size(DeviceMinimum), Some(50.0));
    let pair = result.alternatives.iter().find(|alternative| alternative.label == "maker-pair").unwrap();
    assert_eq!((pair.size.0, pair.fuse.unwrap().0), (50.0, 300.0));
    assert!(pair.tests_failed.contains(&Coordination));
}

#[test]
fn e02_12v_inverter_needs_185_or_two_of_70() {
    let ib = 2400.0 / (0.93 * 9.5);
    let ivd = 2400.0 / (0.93 * 12.0);
    let mut input = circuit(CircuitClass::Main, 12.0, ib, ivd, 2.0, F, 90.0, "class-t");
    input.is_lithium = true;
    input.device.fuse_value = Some(400.0);
    input.device.cable_table = vec![DeviceCableRow { max_length: 5.0, area: 50.0, parallel: 2 }];
    input.device.maker_pair = Some((400.0, 50.0, 2));
    input.device.allows_parallel = true;
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().ib.0, 271.6, 0.05);
    close(result.values.as_ref().unwrap().ivd.0, 215.1, 0.05);
    assert_eq!(result.test_size(Current), Some(120.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(95.0));
    // The row prints 2 x 50, which the test reports as 50
    assert_eq!(result.test_size(DeviceMinimum), Some(50.0));
    assert_eq!(suggested(&result), 185.0);
    assert_eq!(minimum(&result), 185.0);
    deciding(&result, &[Coordination]);
    assert!(result.has_flag("below-maker-value"));
    assert!(result.has_flag("maker-pair-fails-coordination"));
    assert!(result.has_flag("parallel-fault-not-covered"));
    close(drop(&result), 0.158, 0.001);
    let two = result.alternatives.iter().find(|alternative| alternative.label == "two-conductors").unwrap();
    assert_eq!((two.size.0, two.parallel), (70.0, 2));
    close(two.voltage_drop.unwrap().0, 0.187, 0.001);
    // 350 A was chosen before the raise. 400 A doesn't coordinate with 185 mm2: 383.4 A
    assert_eq!(rating(&result), 350.0);
}

#[test]
fn e03_48v_inverter_matches_the_makers_table() {
    let ib = 2400.0 / (0.95 * 38.0);
    let ivd = 2400.0 / (0.95 * 48.0);
    let mut input = circuit(CircuitClass::Main, 48.0, ib, ivd, 2.0, F, 90.0, "class-t");
    input.max_voltage = Some(57.6);
    input.is_lithium = true;
    input.device.fuse_value = Some(125.0);
    input.device.cable_table = vec![row(5.0, 35.0)];
    input.device.maker_pair = Some((125.0, 35.0, 1));
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().ib.0, 66.5, 0.05);
    close(result.values.as_ref().unwrap().ivd.0, 52.6, 0.05);
    assert_eq!(result.test_size(Current), Some(16.0));
    assert_eq!(result.test_size(Coordination), Some(25.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(6.0));
    assert_eq!(suggested(&result), 35.0);
    assert_eq!(minimum(&result), 35.0);
    assert_eq!(rating(&result), 125.0);
    deciding(&result, &[DeviceMinimum]);
    close(drop(&result), 0.145, 0.001);
    close(result.values.as_ref().unwrap().voltage_drop_percent.unwrap().0, 0.30, 0.005);
    assert!(!result.has_flag("maker-pair-fails-coordination"));
}

fn e04(max_temperature: f64) -> CircuitInput {
    let mut input = circuit(CircuitClass::Charge, 24.0, 30.0, 30.0, 1.5, S, max_temperature, "mega-32");
    input.device.fuse_min = Some(35.0);
    input.device.fuse_max = Some(40.0);
    input.device.terminal_max = Some(16.0);
    return input;
}

#[test]
fn e04_mppt_battery_side_depends_on_the_cable_class() {
    let result = size_circuit(&e04(70.0), &strict());
    assert_eq!(suggested(&result), 10.0);
    assert_eq!(minimum(&result), 10.0);
    assert_eq!(rating(&result), 40.0);
    assert_eq!(result.test_size(Current), Some(6.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(6.0));
    deciding(&result, &[Coordination]);
    close(drop(&result), 0.275, 0.001);

    let hotter = size_circuit(&e04(90.0), &strict());
    assert_eq!(suggested(&hotter), 6.0);
    deciding(&hotter, &[Coordination, VoltageDropTarget]);
    close(drop(&hotter), 0.434, 0.001);
}

#[test]
fn e05_pv_string_uses_the_unverified_factor_and_shows_the_size_without_it() {
    let input = CircuitInput {
        class: Some(CircuitClass::Pv),
        nominal_voltage: Some(76.0),
        pv: Some(PvInput { isc: 10.0, imp: 8.5, strings: 1, vmp: 76.0 }),
        length: Some(6.0),
        installation: Some(E),
        ambient: Some(60.0),
        circuits: Some(1),
        cable: cable(90.0),
        no_fuse: true,
        ..CircuitInput::default()
    };
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().f_t.0, 0.707, 0.001);
    assert_eq!(suggested(&result), 4.0);
    assert_eq!(minimum(&result), 4.0);
    assert!(result.fuse.is_none());
    deciding(&result, &[Current]);
    assert!(result.has_flag("isc-factor-unverified"));
    close(drop(&result), 0.601, 0.001);
    let without = result.alternatives.iter().find(|alternative| alternative.label == "without-isc-factor").unwrap();
    assert_eq!(without.size.0, 2.5);
}

fn e06(installation: Installation) -> CircuitInput {
    let ib = 430.0 / (0.88 * 10.0);
    let ivd = 430.0 / (0.88 * 12.0);
    let mut input = circuit(CircuitClass::DcdcInput, 12.0, ib, ivd, 3.0, installation, 70.0, "mega-32");
    input.device.fuse_value = Some(60.0);
    input.device.cable_table = vec![row(0.5, 6.0), row(1.0, 10.0), row(2.0, 10.0), row(5.0, 16.0), row(10.0, 16.0)];
    input.device.terminal_max = Some(16.0);
    input.device.maker_pair = Some((60.0, 16.0, 1));
    return input;
}

#[test]
fn e06_dcdc_input_is_capped_by_its_terminal() {
    let result = size_circuit(&e06(S), &strict());
    close(result.values.as_ref().unwrap().ib.0, 48.9, 0.05);
    close(result.values.as_ref().unwrap().ivd.0, 40.7, 0.05);
    assert_eq!(rating(&result), 60.0);
    assert!(result.has_flag("margin-not-met"));
    assert!(result.has_flag("target-not-met"));
    assert_eq!(result.test_size(Current), Some(10.0));
    assert_eq!(result.test_size(Coordination), Some(16.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(25.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(10.0));
    assert_eq!(suggested(&result), 16.0);
    assert_eq!(minimum(&result), 16.0);
    deciding(&result, &[Coordination, DeviceMinimum]);
    close(drop(&result), 0.400, 0.001);
    close(result.values.as_ref().unwrap().voltage_drop_percent.unwrap().0, 3.34, 0.01);

    // With 0.8 V as the target nothing is capped
    let default = size_circuit(&e06(S), &data());
    assert_eq!(suggested(&default), 16.0);
    assert!(!default.has_flag("target-not-met"));
    assert_eq!(default.test_size(SizingTest::VoltageDropAdvisory), Some(25.0));
}

#[test]
fn e06_in_a_closed_sleeve_conflicts_with_the_terminal() {
    let result = size_circuit(&e06(E), &strict());
    assert_eq!(result.status, SizingStatus::Conflict);
    assert_eq!(result.reason.as_deref(), Some("terminal"));
    assert_eq!(result.suggested, None);
    let options = result.options.join(" ");
    assert!(options.contains("on a surface"), "{options}");
    assert!(options.contains("in free air"), "{options}");
    // 65 x 0.913 = 59.3 A is still below 60 A
    assert!(!options.contains("90 °C"), "{options}");
}

#[test]
fn e07_dcdc_output_matches_the_makers_table() {
    let ib = 430.0 / 24.2;
    let mut input = circuit(CircuitClass::Charge, 24.0, ib, ib, 2.0, S, 70.0, "blade");
    input.device.fuse_value = Some(30.0);
    input.device.cable_table = vec![row(0.5, 4.0), row(1.0, 6.0), row(2.0, 6.0), row(5.0, 10.0), row(10.0, 10.0)];
    input.device.maker_pair = Some((30.0, 6.0, 1));
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(2.5));
    assert_eq!(result.test_size(Coordination), Some(4.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(4.0));
    assert_eq!(result.test_size(DeviceMinimum), Some(6.0));
    assert_eq!(suggested(&result), 6.0);
    assert_eq!(minimum(&result), 6.0);
    assert_eq!(rating(&result), 30.0);
    deciding(&result, &[DeviceMinimum]);
    close(drop(&result), 0.263, 0.001);
}

#[test]
fn e08_small_converter_input_does_not_count_its_internal_fuse() {
    let ib = 110.0 / (0.85 * 16.0);
    let ivd = 110.0 / (0.85 * 24.0);
    let mut input = circuit(CircuitClass::DcdcInput, 24.0, ib, ivd, 2.0, S, 70.0, "blade");
    input.device.has_internal_fuse = true;
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(1.0));
    assert_eq!(result.test_size(Coordination), Some(2.5));
    assert_eq!(suggested(&result), 2.5);
    assert_eq!(minimum(&result), 2.5);
    assert_eq!(rating(&result), 15.0);
    deciding(&result, &[Coordination]);
    close(drop(&result), 0.189, 0.001);
    assert!(result.has_flag("internal-fuse-not-counted"));
}

fn fan(length: f64) -> CircuitInput {
    let mut input = circuit(CircuitClass::General, 12.0, 5.0, 5.0, length, E, 70.0, "blade");
    input.source_limit = Some(39.0);
    return input;
}

#[test]
fn e09_fan_on_the_converter_output() {
    let result = size_circuit(&fan(3.0), &strict());
    assert_eq!(result.test_size(Current), Some(0.75));
    assert_eq!(result.test_size(Coordination), Some(1.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(1.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(2.5));
    assert_eq!(suggested(&result), 2.5);
    assert_eq!(minimum(&result), 1.0);
    assert_eq!(rating(&result), 7.5);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.264, 0.001);
    close(drop_at_minimum(&result), 0.676, 0.001);
    assert!(result.has_flag("fuse-needed-because-source-can-exceed-iz"));

    let default = size_circuit(&fan(3.0), &data());
    assert_eq!(suggested(&default), 1.0);
    assert_eq!(default.test_size(SizingTest::VoltageDropAdvisory), Some(2.5));
}

#[test]
fn e10_string_cables_in_a_2s2p_bank() {
    let mut input = circuit(CircuitClass::Main, 24.0, 134.4 / 2.0, 106.4 / 2.0, 0.5, F, 90.0, "class-t");
    input.is_lithium = true;
    input.strings = Some((2, 70.0));
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(16.0));
    assert_eq!(suggested(&result), 25.0);
    assert_eq!(minimum(&result), 25.0);
    assert_eq!(rating(&result), 90.0);
    deciding(&result, &[Coordination]);
    close(drop(&result), 0.060, 0.001);
    assert_eq!(statuses(&result).main_cable, CheckAnswer::Met);
    assert_eq!(statuses(&result).interrupt, CheckAnswer::NotVerified);
    assert!(result.has_flag("cascade-not-tested"));
}

#[test]
fn e11_long_fan_run() {
    let mut input = fan(12.0);
    input.source_limit = None;
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(0.75));
    assert_eq!(result.test_size(Coordination), Some(1.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(4.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(10.0));
    assert_eq!(suggested(&result), 10.0);
    assert_eq!(minimum(&result), 4.0);
    assert_eq!(rating(&result), 7.5);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.249, 0.001);
    close(drop_at_minimum(&result), 0.646, 0.001);
    // The far-end test only needs the 15 A of two times the rating, so 0.75 mm2 is enough for it
    assert_eq!(result.test_size(SizingTest::FarEndFault), Some(0.75));
    let default = size_circuit(&input, &data());
    assert_eq!(suggested(&default), 4.0);
}

#[test]
fn e12_the_same_fan_with_the_converter_at_the_fan() {
    let ib = 61.0 / (0.85 * 16.0);
    let ivd = 61.0 / (0.85 * 24.0);
    let input = circuit(CircuitClass::General, 24.0, ib, ivd, 12.0, E, 70.0, "blade");
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(0.75));
    assert_eq!(result.test_size(Coordination), Some(1.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(1.0));
    assert_eq!(suggested(&result), 4.0);
    assert_eq!(minimum(&result), 1.0);
    assert_eq!(rating(&result), 7.5);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.385, 0.001);
    close(drop_at_minimum(&result), 1.570, 0.001);
    assert!(result.has_flag("derived-limit"));
}

#[test]
fn e13_fridge_at_12v() {
    let mut input = circuit(CircuitClass::General, 12.0, 6.85, 6.85, 5.0, E, 70.0, "blade");
    input.device.fuse_value = Some(15.0);
    input.device.cable_table = vec![row(2.5, 2.5), row(4.0, 4.0), row(6.0, 6.0), row(10.0, 10.0)];
    input.low_voltage = Some(12.0);
    input.device.min_voltage = Some(10.4);
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(1.0));
    assert_eq!(result.test_size(Coordination), Some(2.5));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(2.5));
    assert_eq!(result.test_size(VoltageDropTarget), Some(6.0));
    assert_eq!(result.test_size(DeviceMinimum), Some(6.0));
    assert_eq!(suggested(&result), 6.0);
    assert_eq!(minimum(&result), 6.0);
    assert_eq!(rating(&result), 15.0);
    deciding(&result, &[DeviceMinimum, VoltageDropTarget]);
    close(drop(&result), 0.247, 0.001);
    close(12.0 - drop(&result), 11.75, 0.01);
}

#[test]
fn e14_fridge_at_24v() {
    let mut input = circuit(CircuitClass::General, 24.0, 3.43, 3.43, 8.0, E, 70.0, "blade");
    input.device.fuse_value = Some(7.5);
    input.device.cable_table = vec![row(5.0, 2.5), row(8.0, 4.0), row(12.0, 6.0), row(20.0, 10.0)];
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(0.75));
    assert_eq!(result.test_size(Coordination), Some(0.75));
    assert_eq!(result.test_size(VoltageDropTarget), Some(2.5));
    assert_eq!(result.test_size(DeviceMinimum), Some(4.0));
    assert_eq!(suggested(&result), 4.0);
    assert_eq!(minimum(&result), 4.0);
    assert_eq!(rating(&result), 7.5);
    deciding(&result, &[DeviceMinimum]);
    close(drop(&result), 0.295, 0.001);
}

fn e15() -> CircuitInput {
    let mut input = circuit(CircuitClass::DcdcInput, 12.0, 39.0, 39.0, 6.0, S, 70.0, "midi-32");
    input.device.fuse_value = Some(50.0);
    input.device.cable_table = vec![row(3.5, 6.0), row(6.0, 10.0), row(10.0, 16.0)];
    return input;
}

#[test]
fn e15_german_dcdc_starter_side() {
    let result = size_circuit(&e15(), &strict());
    assert_eq!(result.test_size(Current), Some(10.0));
    assert_eq!(result.test_size(Coordination), Some(10.0));
    assert_eq!(result.test_size(DeviceMinimum), Some(10.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(16.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(50.0));
    assert_eq!(suggested(&result), 50.0);
    assert_eq!(minimum(&result), 16.0);
    assert_eq!(rating(&result), 50.0);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.250, 0.001);
    close(drop_at_minimum(&result), 0.679, 0.001);

    let default = size_circuit(&e15(), &data());
    assert_eq!(suggested(&default), 16.0);
}

#[test]
fn e16_led_branch() {
    let input = circuit(CircuitClass::General, 12.0, 2.0, 2.0, 6.0, E, 70.0, "blade");
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(0.75));
    assert_eq!(result.test_size(Coordination), Some(0.75));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(0.75));
    assert_eq!(suggested(&result), 2.5);
    assert_eq!(minimum(&result), 0.75);
    assert_eq!(rating(&result), 3.0);
    deciding(&result, &[VoltageDropTarget]);
    close(drop_at_minimum(&result), 0.700, 0.001);
    // 0.75 mm2 as the suggestion, outside a sheath, says so
    let mut bare = circuit(CircuitClass::General, 12.0, 2.0, 2.0, 1.0, S, 70.0, "blade");
    bare.connections = Some(0);
    assert!(size_circuit(&bare, &data()).has_flag("thin-cable-outside-sheath"));
}

#[test]
fn e17_feeder_to_a_fuse_panel() {
    let input = circuit(CircuitClass::General, 12.0, 40.0, 40.0, 3.0, S, 70.0, "mega-32");
    let result = size_circuit(&input, &strict());
    assert_eq!(rating(&result), 60.0);
    assert_eq!(result.test_size(Current), Some(10.0));
    assert_eq!(result.test_size(Coordination), Some(16.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(10.0));
    assert_eq!(suggested(&result), 25.0);
    assert_eq!(minimum(&result), 16.0);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.276, 0.001);
    close(drop_at_minimum(&result), 0.393, 0.001);
}

#[test]
fn e18_alternator_is_the_vehicles_own_wiring() {
    let mut input = circuit(CircuitClass::Charge, 12.0, 180.0, 180.0, 1.5, F, 105.0, "mega-32");
    input.ambient = Some(85.0);
    input.is_vehicle_side = true;
    let result = size_circuit(&input, &strict());
    assert_eq!(result.status, SizingStatus::NoSuggestion);
    assert_eq!(result.suggested, None);
    assert!(result.has_flag("vehicle-side-refer-to-oem"));
    assert_eq!(result.test_size(Current), Some(150.0));
    assert_eq!(result.test_size(Coordination), Some(240.0));
    let information = result.alternatives.iter().find(|alternative| alternative.label == "information-only").unwrap();
    assert_eq!(information.size.0, 240.0);
    assert_eq!(information.fuse.unwrap().0, 225.0);
}

#[test]
fn e19_shore_cord() {
    let mut input = circuit(CircuitClass::Ac, 230.0, 16.0, 16.0, 25.0, F, 60.0, "mcb-ac");
    input.connections = Some(0);
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().f_t.0, 0.816, 0.001);
    assert_eq!(rating(&result), 16.0);
    assert_eq!(result.test_size(Current), Some(2.5));
    assert_eq!(result.test_size(Coordination), Some(2.5));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(2.5));
    assert_eq!(suggested(&result), 4.0);
    assert_eq!(minimum(&result), 2.5);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 4.375, 0.002);
    close(drop_at_minimum(&result), 7.323, 0.002);
    assert!(result.has_flag("second-hand-721-cord-rule"));
}

#[test]
fn e20_48v_converter_input() {
    let ib = 430.0 / (0.87 * 40.0);
    let ivd = 430.0 / (0.87 * 48.0);
    let mut input = circuit(CircuitClass::DcdcInput, 48.0, ib, ivd, 2.0, S, 70.0, "class-t");
    input.max_voltage = Some(57.6);
    input.device.fuse_value = Some(20.0);
    input.device.cable_table = vec![row(0.5, 2.5), row(1.0, 4.0), row(2.0, 4.0), row(5.0, 6.0), row(10.0, 6.0)];
    input.device.maker_pair = Some((20.0, 4.0, 1));
    let result = size_circuit(&input, &strict());
    assert_eq!(result.test_size(Current), Some(1.5));
    assert_eq!(result.test_size(Coordination), Some(4.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(1.0));
    assert_eq!(result.test_size(DeviceMinimum), Some(4.0));
    assert_eq!(suggested(&result), 4.0);
    assert_eq!(minimum(&result), 4.0);
    assert_eq!(rating(&result), 20.0);
    deciding(&result, &[Coordination, DeviceMinimum]);
    close(drop(&result), 0.225, 0.001);
    assert!(result.has_flag("fast-fuse-inrush-unverified"));
}

#[test]
fn e21_welding_cable_keeps_the_stricter_table() {
    let ib = 1000.0 / (0.90 * 10.5);
    let ivd = 1000.0 / (0.90 * 12.0);
    let mut input = circuit(CircuitClass::Main, 12.0, ib, ivd, 1.5, F, 85.0, "mega-32");
    input.cable.as_mut().unwrap().short_circuit_temperature = Some(250.0);
    input.cable.as_mut().unwrap().maker_ratings = vec![(25.0, 173.0)];
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().f_t.0, 0.905, 0.001);
    assert_eq!(result.test_size(Current), Some(35.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(35.0));
    assert_eq!(suggested(&result), 50.0);
    assert_eq!(minimum(&result), 50.0);
    assert_eq!(rating(&result), 150.0);
    deciding(&result, &[Coordination]);
    close(drop(&result), 0.179, 0.001);
    let maker = result.alternatives.iter().find(|alternative| alternative.label == "maker-rating").unwrap();
    assert_eq!(maker.size.0, 25.0);
}

#[test]
fn e22_pump_on_flry() {
    let input = circuit(CircuitClass::General, 12.0, 20.0, 20.0, 4.0, S, 105.0, "blade");
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().f_t.0, 0.931, 0.001);
    assert_eq!(rating(&result), 25.0);
    assert_eq!(result.test_size(Current), Some(4.0));
    assert_eq!(result.test_size(Coordination), Some(4.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(6.0));
    assert_eq!(suggested(&result), 16.0);
    assert_eq!(minimum(&result), 6.0);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.217, 0.001);
    close(drop_at_minimum(&result), 0.605, 0.001);
}

fn e23(family: &str) -> CircuitInput {
    let mut input = circuit(CircuitClass::Main, 12.0, 120.0, 120.0, 1.0, F, 90.0, family);
    input.isc = Some(2100.0);
    input.max_voltage = Some(14.0);
    return input;
}

#[test]
fn e23_agm_main_fuse_depends_on_the_family() {
    let mrbf = size_circuit(&e23("mrbf"), &strict());
    assert_eq!(rating(&mrbf), 150.0);
    assert_eq!(suggested(&mrbf), 70.0);
    assert_eq!(minimum(&mrbf), 70.0);
    deciding(&mrbf, &[Coordination]);
    assert_eq!(statuses(&mrbf).interrupt, CheckAnswer::Met);
    assert!(mrbf.assumptions.iter().any(|assumption| assumption.id == "k2"));

    let class_t = size_circuit(&e23("class-t"), &strict());
    assert_eq!(suggested(&class_t), 50.0);
    assert_eq!(minimum(&class_t), 50.0);
    assert_eq!(rating(&class_t), 150.0);
    assert_eq!(statuses(&class_t).interrupt, CheckAnswer::Met);

    let mega = size_circuit(&e23("mega-32"), &strict());
    assert_eq!(statuses(&mega).interrupt, CheckAnswer::NotMet);
}

#[test]
fn e24_unknown_method_and_ambient_assume_the_worst_and_say_so() {
    let mut input = circuit(CircuitClass::General, 12.0, 20.0, 20.0, 5.0, S, 70.0, "blade");
    input.installation = None;
    input.ambient = None;
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().f_t.0, 0.707, 0.001);
    assert_eq!(result.status, SizingStatus::SuggestedWithAssumptions);
    let ids: Vec<&str> = result.assumptions.iter().map(|assumption| assumption.id.as_str()).collect();
    assert_eq!(ids, ["installation", "ambient"]);
    assert_eq!(rating(&result), 25.0);
    assert_eq!(result.test_size(Current), Some(6.0));
    assert_eq!(result.test_size(Coordination), Some(10.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(6.0));
    assert_eq!(suggested(&result), 16.0);
    assert_eq!(minimum(&result), 10.0);
    deciding(&result, &[VoltageDropTarget]);
    close(drop(&result), 0.280, 0.001);

    let known = circuit(CircuitClass::General, 12.0, 20.0, 20.0, 5.0, S, 70.0, "blade");
    let result = size_circuit(&known, &strict());
    assert_eq!(result.status, SizingStatus::SuggestedVerifiedTestsOnly);
    assert_eq!(suggested(&result), 16.0);
    assert_eq!(minimum(&result), 6.0);
}

#[test]
fn e25_missing_length_sizes_for_current_only_and_answers_not_verified() {
    let mut input = circuit(CircuitClass::General, 12.0, 100.0, 100.0, 1.0, F, 90.0, "mega-32");
    input.length = None;
    input.is_lithium = true;
    let result = size_circuit(&input, &strict());
    assert_eq!(result.status, SizingStatus::NotVerified);
    assert_eq!(rating(&result), 125.0);
    assert_eq!(result.test_size(Current), Some(25.0));
    assert_eq!(result.test_size(Coordination), Some(35.0));
    assert_eq!(suggested(&result), 35.0);
    assert_eq!(minimum(&result), 35.0);
    deciding(&result, &[Coordination]);
    let answer_of = |test: SizingTest| result.per_test.iter().find(|entry| entry.test == test).unwrap().answer;
    assert_eq!(answer_of(VoltageDropTarget), TestAnswer::NotVerified);
    assert_eq!(answer_of(SizingTest::FarEndFault), TestAnswer::NotVerified);
    assert_eq!(answer_of(SizingTest::ShortCircuit), TestAnswer::Sized);
    close(adiabatic_k(90.0, 150.0), 93.1, 0.1);
    assert_eq!(statuses(&result).interrupt, CheckAnswer::NotVerified);
    assert!(result.guidance.iter().any(|text| text.contains("Class T or NH")));
}

#[test]
fn e26_bundled_branches() {
    let mut input = circuit(CircuitClass::General, 12.0, 10.0, 10.0, 4.0, E, 70.0, "blade");
    input.circuits = Some(4);
    let result = size_circuit(&input, &strict());
    close(result.values.as_ref().unwrap().f_g.0, 0.65, 1e-9);
    assert_eq!(rating(&result), 15.0);
    assert_eq!(result.test_size(Current), Some(4.0));
    assert_eq!(result.test_size(Coordination), Some(6.0));
    assert_eq!(result.test_size(SizingTest::VoltageDropHard), Some(2.5));
    assert_eq!(suggested(&result), 6.0);
    assert_eq!(minimum(&result), 6.0);
    deciding(&result, &[Coordination, VoltageDropTarget]);
    close(drop(&result), 0.295, 0.001);
}

#[test]
fn e27_no_voltage_gives_no_size_and_no_fuse() {
    let input = CircuitInput { ib: Some(10.0), ..CircuitInput::default() };
    let result = size_circuit(&input, &strict());
    assert_eq!(result.status, SizingStatus::NoSuggestion);
    assert_eq!(result.reason.as_deref(), Some("voltage-needed"));
    assert_eq!(result.suggested, None);
    assert_eq!(result.fuse, None);
    assert_eq!(result.notice, NOTICE);
}

#[test]
fn the_default_pack_keeps_two_and_a_half_percent_as_advice_on_general_wiring() {
    let result = size_circuit(&e15(), &data());
    assert_eq!(result.test_size(SizingTest::VoltageDropAdvisory), Some(50.0));
    assert_eq!(result.test_size(VoltageDropTarget), Some(16.0));
}

#[test]
fn the_ambient_factor_reproduces_the_published_values() {
    for (limit, ambient, expected) in [(70.0, 40.0, 0.87), (70.0, 50.0, 0.71), (70.0, 60.0, 0.50), (90.0, 40.0, 0.91), (90.0, 50.0, 0.82), (90.0, 60.0, 0.71), (90.0, 70.0, 0.58), (90.0, 80.0, 0.41)] {
        close(temperature_factor(limit, ambient).unwrap(), expected, 0.005);
    }
    assert_eq!(temperature_factor(70.0, 20.0), Some(1.0));
    assert_eq!(temperature_factor(70.0, 70.0), None);
}

#[test]
fn the_short_circuit_constant_reproduces_the_published_values() {
    close(adiabatic_k(70.0, 160.0), 115.0, 0.5);
    close(adiabatic_k(70.0, 150.0), 109.0, 0.5);
    close(adiabatic_k(90.0, 150.0), 93.0, 0.5);
}

#[test]
fn a_device_fuse_smaller_than_the_family_comes_keeps_the_family_and_says_so() {
    let mut input = circuit(CircuitClass::General, 12.0, 6.8, 6.8, 1.0, Installation::FreeAir, 70.0, "mega-32");
    input.device.fuse_max = Some(10.0);
    let result = size_circuit(&input, &data());
    assert_eq!(rating(&result), 40.0);
    assert!(result.has_flag("device-fuse-not-in-family"));
}
