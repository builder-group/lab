//! The few facts the simulation reads from a component's spec row.

use crate::diagram::DiagramNode;
use crate::spec::{FuseFamily, Instrument, Membership, component_spec, fuse_family};

fn has_membership(node: &DiagramNode, membership: Membership) -> bool {
	component_spec(node.component_key()).memberships.contains(&membership)
}

/// On the catalogue's list of consumer units.
pub fn is_consumer_unit(node: &DiagramNode) -> bool {
	has_membership(node, Membership::ConsumerUnit)
}

/// On the catalogue's list of protection devices.
pub fn is_protection_device(node: &DiagramNode) -> bool {
	has_membership(node, Membership::ProtectionDevice)
}

/// A shunt that's part of a BMS, whose contactor can open the circuit.
pub fn shunt_is_bms(node: &DiagramNode) -> bool {
	component_spec(node.component_key()).instrument == Some(Instrument::Bms)
}

/// A fuse that bolts straight onto a battery terminal. It's never collapsed out of a run, as other fuses are.
pub fn is_terminal_fuse(node: &DiagramNode) -> bool {
	fuse_family(node.data.component_id.as_deref().unwrap_or(""), node.data.model.as_deref()) == Some(FuseFamily::Mrbf)
}
