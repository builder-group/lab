//! Capability queries: what a component can do, from its archetype, its own overrides and its model.

use std::cell::RefCell;

use serde::Serialize;

use crate::diagram::DiagramNode;
use crate::memo;
use crate::tables::archetypes::{self, Archetype};
use crate::tables::capabilities as table;

macro_rules! capabilities {
	($($field:ident: $json:literal,)*) => {
		/// Everything a component can do, as callers see it. Field order is the JSON's.
		#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
		pub struct Capabilities {
			#[serde(rename = "defaultDCLoadCurrent")]
			pub default_dc_load_current: Option<f64>,
			$(#[serde(rename = $json)] pub $field: bool,)*
		}

		/// A row of the capability tables: `None` keeps whatever it is layered on.
		#[derive(Clone, Copy, Debug, Default, PartialEq)]
		pub struct CapabilityOverrides {
			pub default_dc_load_current: Option<f64>,
			$(pub $field: Option<bool>,)*
		}

		impl CapabilityOverrides {
			pub const NOTHING: CapabilityOverrides = CapabilityOverrides { default_dc_load_current: None, $($field: None,)* };
		}

		impl Capabilities {
			fn with(mut self, overrides: &CapabilityOverrides) -> Capabilities {
				if overrides.default_dc_load_current.is_some() {
					self.default_dc_load_current = overrides.default_dc_load_current;
				}
				$(if let Some(value) = overrides.$field {
					self.$field = value;
				})*
				self
			}
		}
	};
}

capabilities! {
	has_dc_control_supply: "hasDCControlSupply",
	has_direct_connect_terminal_post: "hasDirectConnectTerminalPost",
	has_independent_mppts: "hasIndependentMppts",
	has_integrated_main_fuse: "hasIntegratedMainFuse",
	has_integrated_solar_charger: "hasIntegratedSolarCharger",
	is_acdc_charger: "isACDCCharger",
	is_ac_distribution_panel: "isACDistributionPanel",
	is_ac_load: "isACLoad",
	is_ac_protection: "isACProtection",
	is_ats: "isATS",
	is_alternator: "isAlternator",
	is_alternator_regulator: "isAlternatorRegulator",
	is_battery: "isBattery",
	is_busbar: "isBusbar",
	is_charge_controller: "isChargeController",
	is_chassis_ground: "isChassisGround",
	is_comb_busbar: "isCombBusbar",
	is_cranking_load: "isCrankingLoad",
	is_dcdc_charger: "isDCDCCharger",
	is_dc_fuse_or_breaker: "isDCFuseOrBreaker",
	is_dc_generator: "isDCGenerator",
	is_dc_load: "isDCLoad",
	is_dc_outlet: "isDCOutlet",
	is_din_rail: "isDinRail",
	is_din_rail_mount: "isDinRailMount",
	is_direct_connect_bus: "isDirectConnectBus",
	is_direct_connect_terminal_mount: "isDirectConnectTerminalMount",
	is_electric_propulsion: "isElectricPropulsion",
	is_fuse_box: "isFuseBox",
	is_fused_busbar: "isFusedBusbar",
	is_hydro_converter: "isHydroConverter",
	is_hydro_generator: "isHydroGenerator",
	is_inline_fuse: "isInlineFuse",
	is_integrated_power_system: "isIntegratedPowerSystem",
	is_intermittent_load: "isIntermittentLoad",
	is_inverter: "isInverter",
	is_inverter_charger: "isInverterCharger",
	is_isolation_switch: "isIsolationSwitch",
	is_leisure_battery: "isLeisureBattery",
	is_lynx_distributor: "isLynxDistributor",
	is_lynx_power_in: "isLynxPowerIn",
	is_mc4_connector: "isMC4Connector",
	is_marine_engine: "isMarineEngine",
	is_pv_combiner: "isPVCombiner",
	is_pass_through_control: "isPassThroughControl",
	is_plug: "isPlug",
	is_selector_switch: "isSelectorSwitch",
	is_shore_power: "isShorePower",
	is_shunt: "isShunt",
	is_solar_panel: "isSolarPanel",
	is_starter_battery: "isStarterBattery",
	is_switch_or_control: "isSwitchOrControl",
	is_vsr: "isVSR",
	is_wind_charge_controller: "isWindChargeController",
	is_wind_turbine: "isWindTurbine",
	is_wire_junction: "isWireJunction",
}

/// What every component of this archetype can do.
pub fn archetype_capabilities(archetype: Archetype) -> Capabilities {
	Capabilities::default().with(table::for_archetype(archetype))
}

/// What a component can do, going only by its id.
pub fn capabilities_for_component(component_id: &str) -> Capabilities {
	if component_id.is_empty() {
		return Capabilities::default();
	}
	memo::by_component_id(&KNOWN, component_id, || work_out_capabilities(component_id))
}

thread_local! {
	static KNOWN: memo::ByComponentId<Capabilities> = RefCell::default();
}

fn work_out_capabilities(component_id: &str) -> Capabilities {
	let mut capabilities = Capabilities::default();
	if let Some(archetype) = archetypes::archetype_for_component(component_id) {
		capabilities = capabilities.with(table::for_archetype(archetype));
	}
	if let Some(overrides) = table::for_component(component_id) {
		capabilities = capabilities.with(overrides);
	}
	capabilities
}

/// What a component can do given the archetype a specific model classified it as. That only overrides components
/// that stand for a whole category. A classification the table doesn't know, even an empty one, means nothing is
/// known about the component.
pub fn capabilities_for_classified_component(component_id: &str, classified_archetype: Option<&str>) -> Capabilities {
	let is_generic = archetypes::archetype_for_component(component_id).is_some_and(Archetype::is_generic);
	let Some(classified) = classified_archetype.filter(|_| is_generic) else {
		return capabilities_for_component(component_id);
	};
	match Archetype::from_name(classified) {
		Some(archetype) if archetype.is_generic() => capabilities_for_component(component_id),
		Some(archetype) => archetype_capabilities(archetype),
		None => Capabilities::default(),
	}
}

/// What this node can do going only by its component, ignoring any classified model. Much of the sizing code asks this
/// rather than `node_capabilities`, and the two differ for generic components.
pub fn key_capabilities(node: &DiagramNode) -> Capabilities {
	capabilities_for_component(node.component_key())
}

/// What this node can do.
pub fn node_capabilities(node: &DiagramNode) -> Capabilities {
	capabilities_for_classified_component(node.component_key(), node.data.classified_archetype.as_deref())
}
