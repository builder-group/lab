//! The component spec table: what the catalogue says about a component beyond its capabilities.

use std::cell::RefCell;

use crate::memo;
use crate::tables::archetypes::archetype_for_component;
pub use crate::tables::component_spec::{
	BmsComms, ComponentSpec, Distributor, DistributorKind, DistributorTrace, FuseFamily, Instrument, ManufacturerFigures, Membership, ModelRow, ModelSpec, Nmea2000, Protection, Protects, SeparateFeeds,
};
use crate::tables::component_spec::{ARCHETYPE_SPECS, COMPONENT_SPECS, MODEL_SPECS};
use crate::tables::positions::{
	COMPONENT_FUSE_POSITIONS, COMPONENT_FUSE_SPECS, COMPONENT_RELAY_POSITIONS, FusePosition, FuseSpec, INLINE_FUSE_ARCHETYPES, MODEL_POSITIONS, ModelPositions, RelayPositions,
};

fn spec_row(rows: &'static [(&'static str, ComponentSpec)], id: &str) -> Option<&'static ComponentSpec> {
	rows.binary_search_by(|(key, _)| (*key).cmp(id)).ok().map(|index| &rows[index].1)
}

/// A group two rows can both set: where both do, the component's values win field by field.
fn overlay<T: Copy>(component: Option<T>, archetype: Option<T>, fields: impl Fn(T, T) -> T) -> Option<T> {
	match (component, archetype) {
		(Some(component), Some(archetype)) => Some(fields(component, archetype)),
		(component, archetype) => component.or(archetype),
	}
}

fn merge_bms_comms(over: BmsComms, under: BmsComms) -> BmsComms {
	BmsComms { closed_loop_comms: over.closed_loop_comms.or(under.closed_loop_comms), reads_bms: over.reads_bms.or(under.reads_bms) }
}

impl ComponentSpec {
	/// This row, with what it leaves unsaid taken from `archetype`. Lists and `distributor` are replaced whole.
	fn over(&self, archetype: &ComponentSpec) -> ComponentSpec {
		ComponentSpec {
			pre_supplied_cable_mm2: self.pre_supplied_cable_mm2.or(archetype.pre_supplied_cable_mm2),
			indicator_amps: self.indicator_amps.or(archetype.indicator_amps),
			distributor: self.distributor.or(archetype.distributor),
			memberships: if self.memberships.is_empty() { archetype.memberships } else { self.memberships },
			relay_positions: if self.relay_positions.is_empty() { archetype.relay_positions } else { self.relay_positions },
			poles: self.poles.or(archetype.poles),
			nmea2000: self.nmea2000.or(archetype.nmea2000),
			protection: overlay(self.protection, archetype.protection, |over, under| Protection {
				auto_size: over.auto_size.or(under.auto_size),
				inline: over.inline.or(under.inline),
				pv: over.pv.or(under.pv),
				parallel_inline: over.parallel_inline.or(under.parallel_inline),
				residual_current: over.residual_current.or(under.residual_current),
				no_overcurrent: over.no_overcurrent.or(under.no_overcurrent),
			}),
			bms_comms: overlay(self.bms_comms, archetype.bms_comms, merge_bms_comms),
			sizing_pass_through: self.sizing_pass_through.or(archetype.sizing_pass_through),
			nameplate_not_a_draw: self.nameplate_not_a_draw.or(archetype.nameplate_not_a_draw),
			always_on: self.always_on.or(archetype.always_on),
			instrument: self.instrument.or(archetype.instrument),
			distributor_trace: overlay(self.distributor_trace, archetype.distributor_trace, |over, under| DistributorTrace {
				inline_protection: over.inline_protection.or(under.inline_protection),
				isolator: over.isolator.or(under.isolator),
				pass_through: over.pass_through.or(under.pass_through),
			}),
			ac_bonds_neutral: self.ac_bonds_neutral.or(archetype.ac_bonds_neutral),
			manufacturer_figures: self.manufacturer_figures.or(archetype.manufacturer_figures),
			family: self.family.or(archetype.family),
		}
	}
}

/// A component's spec: its own row laid over its archetype's. Either may be missing.
pub fn component_spec(component_id: &str) -> ComponentSpec {
	memo::by_component_id(&KNOWN, component_id, || work_out_component_spec(component_id))
}

thread_local! {
	static KNOWN: memo::ByComponentId<ComponentSpec> = RefCell::default();
}

fn work_out_component_spec(component_id: &str) -> ComponentSpec {
	let archetype = archetype_for_component(component_id).and_then(|archetype| spec_row(&ARCHETYPE_SPECS, archetype.name()));
	let own = spec_row(&COMPONENT_SPECS, component_id).copied().unwrap_or(ComponentSpec::NOTHING);
	archetype.map_or(own, |archetype| own.over(archetype))
}

/// Every model of a component that has anything to say.
pub fn models_of(component_id: &str) -> &'static [ModelRow] {
	let start = MODEL_SPECS.partition_point(|row| row.component_id < component_id);
	let end = MODEL_SPECS.partition_point(|row| row.component_id <= component_id);
	&MODEL_SPECS[start..end]
}

/// What this model of a component changes, if it changes anything.
pub fn model_spec(component_id: &str, model: &str) -> Option<&'static ModelSpec> {
	models_of(component_id).iter().find(|row| row.model == model).map(|row| &row.spec)
}

/// How a component talks to a BMS. A model's values win over the component's, field by field.
pub fn bms_comms(component_id: &str, model: Option<&str>) -> BmsComms {
	let for_model = model.and_then(|model| model_spec(component_id, model)).and_then(|spec| spec.bms_comms);
	overlay(for_model, component_spec(component_id).bms_comms, merge_bms_comms).unwrap_or_default()
}

/// Whether a component bonds neutral to earth. A model's value wins over the component's.
pub fn ac_bonds_neutral(component_id: &str, model: Option<&str>) -> Option<bool> {
	model.and_then(|model| model_spec(component_id, model)).and_then(|spec| spec.ac_bonds_neutral).or(component_spec(component_id).ac_bonds_neutral)
}

/// The fuse family of a component's slots. A model's value wins over the component's.
pub fn fuse_family(component_id: &str, model: Option<&str>) -> Option<FuseFamily> {
	model.and_then(|model| model_spec(component_id, model)).and_then(|spec| spec.slot_family).or(component_spec(component_id).family)
}

fn model_row(component_id: &str, model: Option<&str>) -> Option<&'static ModelPositions> {
	let model = model?;
	MODEL_POSITIONS.iter().find(|row| row.component_id == component_id && row.model == model)
}

/// Separately fused positions on this holder. A model's own list wins over the component's.
pub fn fuse_positions(component_id: &str, model: Option<&str>) -> &'static [FusePosition] {
	if let Some(row) = model_row(component_id, model).filter(|row| !row.fuses.is_empty()) {
		return row.fuses;
	}
	COMPONENT_FUSE_POSITIONS.iter().find(|(id, _)| *id == component_id).map_or(&[], |(_, fuses)| fuses)
}

/// Separate relays in this case. A model's own list wins over the component's.
pub fn relay_positions(component_id: &str, model: Option<&str>) -> RelayPositions {
	if let Some(row) = model_row(component_id, model).filter(|row| !row.relays.is_empty()) {
		return row.relays;
	}
	COMPONENT_RELAY_POSITIONS.iter().find(|(id, _)| *id == component_id).map_or(&[], |(_, relays)| relays)
}

fn fuse_spec(component_id: &str) -> Option<&'static FuseSpec> {
	COMPONENT_FUSE_SPECS.iter().find(|row| row.component_id == component_id)
}

/// Whether the component has a board of fuse slots.
pub fn has_fuse_board(component_id: &str) -> bool {
	fuse_spec(component_id).is_some_and(|row| row.has_fuse_board)
}

/// Whether the component's board makes it a fuse box, leaving its capabilities no say.
pub fn board_makes_fuse_box(component_id: &str) -> bool {
	fuse_spec(component_id).is_some_and(|row| row.has_fuse_board && !row.board_defers_to_capabilities)
}

/// Whether the spec calls this an inline fuse, either on the component or its archetype.
pub fn is_inline_fuse(component_id: &str) -> bool {
	match fuse_spec(component_id).and_then(|row| row.inline_fuse) {
		Some(inline) => inline,
		None => archetype_for_component(component_id).is_some_and(|archetype| INLINE_FUSE_ARCHETYPES.contains(&archetype.name())),
	}
}
