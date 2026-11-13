//! What each archetype and component can do. A `None` inherits, so only what a row says is here. Rows stay sorted: lookups
//! binary-search them.

use super::archetypes::Archetype;
use crate::capabilities::CapabilityOverrides;

const NOTHING: CapabilityOverrides = CapabilityOverrides::NOTHING;

/// Capabilities by archetype, in `Archetype` order.
const ARCHETYPE_CAPABILITIES: [CapabilityOverrides; 81] = [
	// ac-cooking
	CapabilityOverrides { is_ac_load: Some(true), ..NOTHING },
	// ac-dc-charger
	CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING },
	// ac-dc-distribution-panel
	CapabilityOverrides { is_ac_distribution_panel: Some(true), is_ac_protection: Some(true), is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(true), ..NOTHING },
	// ac-electronics
	CapabilityOverrides { is_ac_load: Some(true), ..NOTHING },
	// ac-fridge
	CapabilityOverrides { is_ac_load: Some(true), ..NOTHING },
	// ac-socket
	CapabilityOverrides { is_ac_load: Some(true), ..NOTHING },
	// ac-source-selector
	CapabilityOverrides { is_pass_through_control: Some(true), is_selector_switch: Some(true), is_switch_or_control: Some(true), ..NOTHING },
	// actuator
	CapabilityOverrides { default_dc_load_current: Some(3.0), is_dc_load: Some(true), ..NOTHING },
	// alternator
	CapabilityOverrides { is_alternator: Some(true), ..NOTHING },
	// alternator-regulator
	CapabilityOverrides { is_alternator_regulator: Some(true), ..NOTHING },
	// anl-fuse
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING },
	// ats
	CapabilityOverrides { is_ats: Some(true), ..NOTHING },
	// battery-monitoring
	CapabilityOverrides { is_shunt: Some(true), ..NOTHING },
	// battery-selector-switch
	CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), is_selector_switch: Some(true), is_switch_or_control: Some(true), ..NOTHING },
	// busbar
	CapabilityOverrides { has_direct_connect_terminal_post: Some(true), is_busbar: Some(true), ..NOTHING },
	// chassis-ground
	CapabilityOverrides { is_chassis_ground: Some(true), ..NOTHING },
	// comb-busbar
	CapabilityOverrides { is_comb_busbar: Some(true), ..NOTHING },
	// connector-strip
	CapabilityOverrides { is_pass_through_control: Some(true), is_wire_junction: Some(true), ..NOTHING },
	// consumer-unit
	CapabilityOverrides { is_ac_distribution_panel: Some(true), is_ac_protection: Some(true), ..NOTHING },
	// custom-ac
	CapabilityOverrides { is_ac_load: Some(true), ..NOTHING },
	// custom-component
	CapabilityOverrides { ..NOTHING },
	// custom-dc
	CapabilityOverrides { is_dc_load: Some(true), ..NOTHING },
	// dc-breaker
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING },
	// dc-dc-charger
	CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING },
	// dc-electronics
	CapabilityOverrides { default_dc_load_current: Some(10.0), is_dc_load: Some(true), ..NOTHING },
	// dc-fridge
	CapabilityOverrides { default_dc_load_current: Some(8.0), is_dc_load: Some(true), ..NOTHING },
	// dc-fuse-box
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(true), ..NOTHING },
	// dc-generator
	CapabilityOverrides { is_dc_generator: Some(true), ..NOTHING },
	// dc-lighting
	CapabilityOverrides { default_dc_load_current: Some(2.0), is_dc_load: Some(true), ..NOTHING },
	// dc-motor-load
	CapabilityOverrides { default_dc_load_current: Some(15.0), is_dc_load: Some(true), ..NOTHING },
	// dc-outlet
	CapabilityOverrides { default_dc_load_current: Some(15.0), is_dc_load: Some(true), is_dc_outlet: Some(true), ..NOTHING },
	// dimmer
	CapabilityOverrides { is_pass_through_control: Some(true), is_switch_or_control: Some(true), ..NOTHING },
	// din-rail
	CapabilityOverrides { is_din_rail: Some(true), ..NOTHING },
	// electric-propulsion
	CapabilityOverrides { is_dc_load: Some(true), is_electric_propulsion: Some(true), ..NOTHING },
	// flexible-solar-panel
	CapabilityOverrides { is_solar_panel: Some(true), ..NOTHING },
	// fused-busbar
	CapabilityOverrides { is_busbar: Some(true), is_dc_fuse_or_breaker: Some(true), is_fused_busbar: Some(true), ..NOTHING },
	// galvanic-isolator
	CapabilityOverrides { is_pass_through_control: Some(true), ..NOTHING },
	// generic-controller
	CapabilityOverrides { is_pass_through_control: Some(true), ..NOTHING },
	// heating-system
	CapabilityOverrides { default_dc_load_current: Some(10.0), is_dc_load: Some(true), ..NOTHING },
	// hydro-converter
	CapabilityOverrides { is_charge_controller: Some(true), is_hydro_converter: Some(true), ..NOTHING },
	// hydro-generator
	CapabilityOverrides { is_hydro_generator: Some(true), ..NOTHING },
	// ignition
	CapabilityOverrides { ..NOTHING },
	// inline-blade-fuse
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING },
	// integrated-power-system
	CapabilityOverrides { is_integrated_power_system: Some(true), ..NOTHING },
	// inverter
	CapabilityOverrides { is_inverter: Some(true), ..NOTHING },
	// inverter-charger
	CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING },
	// inverter-charger-mppt
	CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING },
	// isolation-switch
	CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING },
	// isolation-transformer
	CapabilityOverrides { ..NOTHING },
	// leisure-battery
	CapabilityOverrides { has_direct_connect_terminal_post: Some(true), is_battery: Some(true), is_leisure_battery: Some(true), ..NOTHING },
	// lighting-controller
	CapabilityOverrides { is_pass_through_control: Some(true), ..NOTHING },
	// marine-engine
	CapabilityOverrides { is_marine_engine: Some(true), ..NOTHING },
	// mc4-connector
	CapabilityOverrides { is_mc4_connector: Some(true), ..NOTHING },
	// mcb
	CapabilityOverrides { is_ac_protection: Some(true), is_din_rail_mount: Some(true), ..NOTHING },
	// mega-fuse
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING },
	// midi-mini-fuse
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING },
	// mppt-controller
	CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING },
	// mrbf-fuse
	CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING },
	// power-station
	CapabilityOverrides { is_battery: Some(true), is_leisure_battery: Some(true), ..NOTHING },
	// pv-combiner
	CapabilityOverrides { is_mc4_connector: Some(true), is_pv_combiner: Some(true), ..NOTHING },
	// pwm-controller
	CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING },
	// rcd-rcbo
	CapabilityOverrides { is_ac_protection: Some(true), is_din_rail_mount: Some(true), ..NOTHING },
	// relay
	CapabilityOverrides { is_pass_through_control: Some(true), is_switch_or_control: Some(true), ..NOTHING },
	// rigid-solar-panel
	CapabilityOverrides { is_solar_panel: Some(true), ..NOTHING },
	// sensor
	CapabilityOverrides { default_dc_load_current: Some(1.0), is_dc_load: Some(true), ..NOTHING },
	// shape
	CapabilityOverrides { ..NOTHING },
	// shore-power-inlet
	CapabilityOverrides { is_shore_power: Some(true), ..NOTHING },
	// spd
	CapabilityOverrides { is_din_rail_mount: Some(true), ..NOTHING },
	// split-charge-diode
	CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING },
	// split-charge-relay
	CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING },
	// starter-battery
	CapabilityOverrides { has_direct_connect_terminal_post: Some(true), is_battery: Some(true), is_starter_battery: Some(true), ..NOTHING },
	// switch
	CapabilityOverrides { is_pass_through_control: Some(true), is_switch_or_control: Some(true), ..NOTHING },
	// switch-panel
	CapabilityOverrides { is_pass_through_control: Some(true), is_switch_or_control: Some(true), ..NOTHING },
	// system-monitor
	CapabilityOverrides { ..NOTHING },
	// tap-piggyback
	CapabilityOverrides { is_pass_through_control: Some(true), is_wire_junction: Some(true), ..NOTHING },
	// usb-outlet
	CapabilityOverrides { default_dc_load_current: Some(3.0), is_dc_load: Some(true), is_dc_outlet: Some(true), ..NOTHING },
	// ventilation-fan
	CapabilityOverrides { default_dc_load_current: Some(3.0), is_dc_load: Some(true), ..NOTHING },
	// wago
	CapabilityOverrides { is_pass_through_control: Some(true), is_wire_junction: Some(true), ..NOTHING },
	// water-pump
	CapabilityOverrides { default_dc_load_current: Some(5.0), is_dc_load: Some(true), ..NOTHING },
	// wind-charge-controller
	CapabilityOverrides { is_charge_controller: Some(true), is_wind_charge_controller: Some(true), ..NOTHING },
	// wind-turbine
	CapabilityOverrides { is_wind_turbine: Some(true), ..NOTHING },
];

/// Where a component differs from its archetype, sorted by component id.
const COMPONENT_CAPABILITIES: [(&str, CapabilityOverrides); 281] = [
	("ac-dc-distribution-panel", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("ac-din-main-switch", CapabilityOverrides { is_din_rail_mount: Some(true), is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("ac-isolator", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("actisense-sbn-2", CapabilityOverrides { is_dc_load: Some(true), ..NOTHING }),
	("actuator-controller", CapabilityOverrides { is_dc_load: Some(true), ..NOTHING }),
	("aferiy-haven-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("aferiy-haven3600-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("aferiy-nomad-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("aferiy-nomad1200-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("aferiy-nomad1800-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("anderson-powerpole", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("anderson-sb-connector", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("anker-solix-f3800", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("anker-solix-f3800-plus", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("ats", CapabilityOverrides { is_din_rail_mount: Some(true), ..NOTHING }),
	("battery-monitor-display", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("battery-protect", CapabilityOverrides { is_pass_through_control: Some(true), ..NOTHING }),
	("battleborn-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("bep-dvsr", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("bep-hd-vss", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("bep-vss", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("bilge-pump-float-switch", CapabilityOverrides { is_dc_load: Some(false), is_pass_through_control: Some(true), is_switch_or_control: Some(true), ..NOTHING }),
	("blue-sea-4161-push-button", CapabilityOverrides { is_dc_load: Some(false), ..NOTHING }),
	("blue-sea-5191", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("blue-sea-6006", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("blue-sea-ac-main-panel", CapabilityOverrides { is_din_rail_mount: Some(false), ..NOTHING }),
	("blue-sea-anl-block-dual", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(false), is_inline_fuse: Some(true), ..NOTHING }),
	("blue-sea-elci-main", CapabilityOverrides { is_din_rail_mount: Some(false), ..NOTHING }),
	("blue-sea-ml-acr", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("blue-sea-ml-solenoid", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("blue-sea-mrbf-dual", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("blue-sea-mrbf-single", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("blue-sea-si-acr", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("bluetti-apex-300", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("bluetti-elite-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("bluetti-expansion-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), has_integrated_solar_charger: Some(true), ..NOTHING }),
	("bluetti-expansion-battery-k", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("bluetti-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("bms", CapabilityOverrides { is_lynx_power_in: Some(true), is_shunt: Some(true), ..NOTHING }),
	("bow-thruster", CapabilityOverrides { default_dc_load_current: Some(300.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("camlock-single-pole", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("cannon-electric-downrigger", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("cbe-csb-separator", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("cbe-dl30", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("cbe-ds300", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("cbe-erp-ivt-inverter", CapabilityOverrides { is_ats: Some(true), is_inverter: Some(true), ..NOTHING }),
	("cigarette-outlet", CapabilityOverrides { default_dc_load_current: Some(15.0), is_dc_load: Some(true), is_dc_outlet: Some(true), ..NOTHING }),
	("class-t-fuse", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING }),
	("ctek-d250se", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("ctek-mxs-charger", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("ctek-onboard-charger", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("davit", CapabilityOverrides { is_intermittent_load: Some(true), ..NOTHING }),
	("dc-inline-breaker", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING }),
	("dc-isolator", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("dc-isolator-dual", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("dc-mcb", CapabilityOverrides { is_ac_protection: Some(false), is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING }),
	("dc-mcb-double", CapabilityOverrides { is_ac_protection: Some(false), is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING }),
	("dc-router", CapabilityOverrides { default_dc_load_current: Some(2.0), is_dc_load: Some(true), ..NOTHING }),
	("deutsch-connector", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("discover-helios-ess-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("distribution-panel", CapabilityOverrides { is_ac_distribution_panel: Some(false), is_ac_protection: Some(false), is_din_rail: Some(true), ..NOTHING }),
	("downrigger", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("ecoflow-delta-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("ecoflow-delta-pro-3", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("ecoflow-delta-pro-ultra", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("ecoflow-delta-pro-ultra-x", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("ecoflow-power-dock", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("ecoflow-power-hub", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_dcdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("ecoflow-river-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("ecoworthy-dcdc-charger", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("eg4-12000xp-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("eg4-12kpv-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("eg4-18kpv-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("eg4-6000xp-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("eg4-flexboss18-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("eg4-flexboss21-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("eg4-lifepower4-battery", CapabilityOverrides { has_integrated_main_fuse: Some(true), ..NOTHING }),
	("eg4-wallmount-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), has_integrated_main_fuse: Some(true), ..NOTHING }),
	("egis-7610-acr", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("egis-mini-acr", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("egis-mrbf-dual", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("egis-mrbf-single", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("egis-xd-acr", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("egis-xd-lvd", CapabilityOverrides { is_pass_through_control: Some(true), ..NOTHING }),
	("electric-reel", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("enerdrive-vsr160", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("energy-meter", CapabilityOverrides { is_din_rail_mount: Some(true), ..NOTHING }),
	("epever-tracer-mppt", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("epoch-elite-v2t", CapabilityOverrides { has_integrated_main_fuse: Some(true), ..NOTHING }),
	("epropulsion-e-series-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("epropulsion-e100-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("fogstar-charger", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("fogstar-power-station", CapabilityOverrides { has_integrated_solar_charger: Some(true), ..NOTHING }),
	("fortress-envy-duo-21-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("fortress-envy-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("fortress-eway", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("franklinwh-apower-s", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("fused-busbar-pos", CapabilityOverrides { is_busbar: Some(true), is_dc_fuse_or_breaker: Some(true), is_fused_busbar: Some(true), is_lynx_distributor: Some(true), ..NOTHING }),
	("fused-busbar-pos-neg", CapabilityOverrides { is_busbar: Some(true), is_dc_fuse_or_breaker: Some(true), is_fused_busbar: Some(true), is_lynx_distributor: Some(true), ..NOTHING }),
	("gep-fmfh", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("glendinning-cablemaster", CapabilityOverrides { default_dc_load_current: Some(10.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("glendinning-hosemaster", CapabilityOverrides { default_dc_load_current: Some(4.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("gopower-asw-inverter", CapabilityOverrides { is_ats: Some(true), is_inverter: Some(true), ..NOTHING }),
	("horn", CapabilityOverrides { is_intermittent_load: Some(true), ..NOTHING }),
	("hybrid-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("inboard-motor", CapabilityOverrides { default_dc_load_current: Some(5.0), is_alternator: Some(true), is_dc_load: Some(true), ..NOTHING }),
	("inline-mc4-fuse", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), ..NOTHING }),
	("isolator-switch", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("kickass-vsr", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("kings-isolator", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("latching-push-button", CapabilityOverrides { is_dc_load: Some(false), ..NOTHING }),
	("led-strip-bt-dongle", CapabilityOverrides { is_dc_load: Some(true), ..NOTHING }),
	("lindgrenpitman-electric-reel", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("litime-dcdc-mppt", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("litime-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("litime-inverter-charger", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("litime-inverter-charger-mppt", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("mastervolt-ac-master", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("mastervolt-chargemaster-plus", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("mastervolt-mac-plus", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("mastervolt-magic", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("mastervolt-mass-charger", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("mastervolt-mass-combi-pro", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("mastervolt-mass-combi-ultra", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("mastervolt-mass-sine", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("mersen-uscc1", CapabilityOverrides { is_din_rail_mount: Some(true), ..NOTHING }),
	("mg-master-lv", CapabilityOverrides { is_busbar: Some(true), is_dc_fuse_or_breaker: Some(true), is_fused_busbar: Some(true), is_shunt: Some(true), ..NOTHING }),
	("midnite-mnepv-breaker", CapabilityOverrides { is_din_rail_mount: Some(true), ..NOTHING }),
	("midnite-mnspd", CapabilityOverrides { is_din_rail_mount: Some(false), ..NOTHING }),
	("minnkota-raptor", CapabilityOverrides { default_dc_load_current: Some(70.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("minnkota-talon", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("momentary-push-button", CapabilityOverrides { is_dc_load: Some(false), ..NOTHING }),
	("mrbf-terminal-fuse", CapabilityOverrides { is_direct_connect_terminal_mount: Some(true), ..NOTHING }),
	("narva-vsr", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("nmea2000-power-tee", CapabilityOverrides { is_dc_load: Some(true), ..NOTHING }),
	("outboard-motor", CapabilityOverrides { default_dc_load_current: Some(5.0), is_alternator: Some(true), is_dc_load: Some(true), ..NOTHING }),
	("powerpole-hpu", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("powerpole-micro", CapabilityOverrides { is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("powerpole-one-pump", CapabilityOverrides { default_dc_load_current: Some(12.6), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("precisioncircuits-li-bim", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("projecta-dbc-isolator", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("projecta-vsr150", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("pv-isolator", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("pv-isolator-switch", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("pv-mcb", CapabilityOverrides { is_ac_protection: Some(false), is_dc_fuse_or_breaker: Some(true), is_inline_fuse: Some(true), ..NOTHING }),
	("pytes-ebox-rack-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("pytes-pi-lv1-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), has_integrated_main_fuse: Some(true), ..NOTHING }),
	("pytes-v16-lite-battery", CapabilityOverrides { has_integrated_main_fuse: Some(true), ..NOTHING }),
	("pytes-v16-wall-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), has_integrated_main_fuse: Some(true), ..NOTHING }),
	("pytes-v5-alpha-plus-rack-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), has_integrated_main_fuse: Some(true), ..NOTHING }),
	("pytes-v5-alpha-rack-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("pytes-wall-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), has_integrated_main_fuse: Some(true), ..NOTHING }),
	("redarc-bcdc-alpha", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("redarc-bcdc-classic", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("redarc-bcdc-single-input", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("redarc-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("redarc-manager-bms", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("redarc-sbi", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("redarc-smart-battery-monitor", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("redarc-srp-mppt", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("redarc-tvms", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(true), is_pass_through_control: Some(true), is_shunt: Some(false), ..NOTHING }),
	("renogy-battery-charger", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("renogy-battery-monitor", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("renogy-bifacial-panel", CapabilityOverrides { is_solar_panel: Some(true), ..NOTHING }),
	("renogy-dcdc-mppt", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("renogy-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("renogy-inverter-charger", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("renogy-inverter-charger-pro", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("renogy-ip67-dcdc-mppt", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("renogy-one-core", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("renogy-rego-dcdc", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("renogy-rego-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("renogy-rego-inverter-charger", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("renogy-rego-mppt", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("renogy-rover-mppt", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("renogy-shunt", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("renogy-shunt-300", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("renogy-wanderer-pwm", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("renon-ebrick-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("renon-xcellent-plus-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("richsolar-alpha-5-pro-battery", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), ..NOTHING }),
	("richsolar-bravo-50-dc", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("richsolar-nova-12k-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("richsolar-nova-6k-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("richsolar-nova-switch", CapabilityOverrides { is_ats: Some(true), is_inverter: Some(true), ..NOTHING }),
	("sae-connector", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("safiery-scotty-ai", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("safiery-star-light", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(true), ..NOTHING }),
	("safiery-star-power", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(true), ..NOTHING }),
	("safiery-star-rover", CapabilityOverrides { is_dc_fuse_or_breaker: Some(true), is_fuse_box: Some(true), ..NOTHING }),
	("sargent-charger", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("sargent-pms", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("sargent-pms-solar", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), ..NOTHING }),
	("seakeeper-gyro-ac", CapabilityOverrides { has_dc_control_supply: Some(true), is_dc_load: Some(true), ..NOTHING }),
	("shallow-water-anchor", CapabilityOverrides { default_dc_load_current: Some(30.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("shunt", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("smart-shunt", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("smartgyro-gyro", CapabilityOverrides { has_dc_control_supply: Some(true), is_dc_load: Some(true), ..NOTHING }),
	("smartplug-elci-kit", CapabilityOverrides { is_din_rail_mount: Some(false), ..NOTHING }),
	("solark-12k-2p-ll-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("solark-12k-2p-n-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("solark-limitless-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("starlink", CapabilityOverrides { default_dc_load_current: Some(10.0), is_dc_load: Some(true), ..NOTHING }),
	("starter-motor", CapabilityOverrides { default_dc_load_current: Some(250.0), is_cranking_load: Some(true), is_dc_load: Some(true), ..NOTHING }),
	("sterling-bbs1230", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("sterling-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("sterling-pro-charge-ultra", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("sterling-pro-combi", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("sterling-saturn-dcdc", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("sterling-trident-bbws", CapabilityOverrides { is_charge_controller: Some(true), is_dcdc_charger: Some(true), ..NOTHING }),
	("stern-thruster", CapabilityOverrides { default_dc_load_current: Some(300.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("tbb-riio-sun-ii-inverter", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("tesla-powerwall-3", CapabilityOverrides { has_independent_mppts: Some(true), ..NOTHING }),
	("trailer-connector-flat", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("trailer-connector-round", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("trim-tab-actuator", CapabilityOverrides { default_dc_load_current: Some(8.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("trim-tab-hpu", CapabilityOverrides { default_dc_load_current: Some(40.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("trolling-motor", CapabilityOverrides { default_dc_load_current: Some(70.0), is_dc_load: Some(true), ..NOTHING }),
	("usb-hub", CapabilityOverrides { is_dc_load: Some(true), ..NOTHING }),
	("usb-outlet", CapabilityOverrides { default_dc_load_current: Some(3.0), is_dc_load: Some(true), is_dc_outlet: Some(true), ..NOTHING }),
	("victron-argofet", CapabilityOverrides { is_dcdc_charger: Some(true), is_vsr: Some(true), ..NOTHING }),
	("victron-battery-balancer", CapabilityOverrides { default_dc_load_current: Some(1.0), is_dc_load: Some(true), is_shunt: Some(false), ..NOTHING }),
	("victron-battery-protect", CapabilityOverrides { is_pass_through_control: Some(true), ..NOTHING }),
	("victron-battery-switch", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("victron-blue-smart-charger", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-blue-smart-charger-portable", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-bmv-monitor", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("victron-buck-boost", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("victron-centaur", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-cyrix", CapabilityOverrides { is_vsr: Some(true), ..NOTHING }),
	("victron-easysolar", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-easysolar-ii-gx", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-energy-meter", CapabilityOverrides { is_din_rail_mount: Some(true), ..NOTHING }),
	("victron-filax-2", CapabilityOverrides { is_ats: Some(true), ..NOTHING }),
	("victron-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("victron-inverter-rs", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("victron-inverter-rs-solar", CapabilityOverrides { is_charge_controller: Some(true), is_inverter: Some(true), ..NOTHING }),
	("victron-inverter-smart", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("victron-lynx-class-t-power-in", CapabilityOverrides { is_busbar: Some(true), is_dc_fuse_or_breaker: Some(true), is_direct_connect_bus: Some(true), is_fuse_box: Some(false), is_fused_busbar: Some(false), is_inline_fuse: Some(true), is_lynx_power_in: Some(true), ..NOTHING }),
	("victron-lynx-distributor", CapabilityOverrides { is_busbar: Some(true), is_dc_fuse_or_breaker: Some(true), is_direct_connect_bus: Some(true), is_fused_busbar: Some(true), is_lynx_distributor: Some(true), ..NOTHING }),
	("victron-lynx-power-in", CapabilityOverrides { has_direct_connect_terminal_post: Some(false), is_busbar: Some(true), is_direct_connect_bus: Some(true), is_fuse_box: Some(false), is_lynx_power_in: Some(true), ..NOTHING }),
	("victron-lynx-shunt", CapabilityOverrides { is_busbar: Some(true), is_direct_connect_bus: Some(true), is_shunt: Some(true), ..NOTHING }),
	("victron-lynx-smart-bms", CapabilityOverrides { is_direct_connect_bus: Some(true), is_lynx_power_in: Some(true), is_shunt: Some(true), ..NOTHING }),
	("victron-multi-rs-solar", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multi-rs19-solar", CapabilityOverrides { is_acdc_charger: Some(true), is_charge_controller: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multiplus", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multiplus-2000", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multiplus-500", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multiplus-ii", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multiplus-ii-2x120v", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-multiplus-ii-gx", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-orion", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("victron-orion-ip67", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("victron-orion-ip67-1200", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("victron-orion-tr", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("victron-orion-xs", CapabilityOverrides { is_dcdc_charger: Some(true), ..NOTHING }),
	("victron-phoenix-inverter", CapabilityOverrides { is_inverter: Some(true), ..NOTHING }),
	("victron-phoenix-ip43", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-quattro", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-quattro-ii", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-quattro-ii-2x120v", CapabilityOverrides { is_acdc_charger: Some(true), is_inverter: Some(true), is_inverter_charger: Some(true), ..NOTHING }),
	("victron-skylla-i", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-skylla-ip44", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-skylla-ip65", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-skylla-tg", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("victron-smart-bms", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("victron-smart-shunt", CapabilityOverrides { is_shunt: Some(true), ..NOTHING }),
	("victron-smart-solar-mppt", CapabilityOverrides { is_charge_controller: Some(true), ..NOTHING }),
	("voltacon-din-dc-isolator-32", CapabilityOverrides { is_din_rail_mount: Some(true), is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("voltacon-din-dc-isolator-63", CapabilityOverrides { is_din_rail_mount: Some(true), is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("voltacon-volta-switch-dc-isolator", CapabilityOverrides { is_isolation_switch: Some(true), is_pass_through_control: Some(true), ..NOTHING }),
	("wago-832", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
	("warn-winch", CapabilityOverrides { default_dc_load_current: Some(358.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("wfco-power-center-8500", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("wfco-power-center-8700", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("wfco-power-center-8900", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("wfco-power-center-9500", CapabilityOverrides { is_acdc_charger: Some(true), ..NOTHING }),
	("winch", CapabilityOverrides { default_dc_load_current: Some(360.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("windlass", CapabilityOverrides { default_dc_load_current: Some(120.0), is_dc_load: Some(true), is_intermittent_load: Some(true), ..NOTHING }),
	("wireless-charger", CapabilityOverrides { default_dc_load_current: Some(3.0), is_dc_load: Some(true), is_dc_outlet: Some(true), ..NOTHING }),
	("xt-connector", CapabilityOverrides { is_plug: Some(true), ..NOTHING }),
];

pub fn for_archetype(archetype: Archetype) -> &'static CapabilityOverrides {
	&ARCHETYPE_CAPABILITIES[archetype as usize]
}

pub fn for_component(component_id: &str) -> Option<&'static CapabilityOverrides> {
	let at = COMPONENT_CAPABILITIES.binary_search_by(|(id, _)| id.as_bytes().cmp(component_id.as_bytes())).ok()?;
	Some(&COMPONENT_CAPABILITIES[at].1)
}
