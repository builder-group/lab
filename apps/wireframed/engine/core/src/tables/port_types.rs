//! Port types, the JSON's `type`. Rows stay sorted: lookups binary-search them.

/// One port type.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PortType {
	pub id: &'static str,
	/// The conductor a port of this type carries, if it is one.
	pub conductor: Option<&'static str>,
	/// The role names it may have.
	pub roles: &'static [&'static str],
}

const PORT_TYPES: [PortType; 21] = [
	PortType { id: "DC+", conductor: Some("DC+"), roles: &["in", "out", "load", "bat", "bus", "common", "position"] },
	PortType { id: "DC-", conductor: Some("DC-"), roles: &["in", "out", "load", "bat", "bus", "common", "position"] },
	PortType { id: "ETHERNET", conductor: Some("ETHERNET"), roles: &[] },
	PortType { id: "GND", conductor: Some("EARTH"), roles: &[] },
	PortType { id: "HDMI", conductor: Some("HDMI"), roles: &[] },
	PortType { id: "L", conductor: Some("L"), roles: &["in", "out", "common", "position"] },
	PortType { id: "L1", conductor: Some("L1"), roles: &["in", "out", "common", "position"] },
	PortType { id: "L2", conductor: Some("L2"), roles: &["in", "out", "common", "position"] },
	PortType { id: "L3", conductor: Some("L3"), roles: &["in", "out", "common", "position"] },
	PortType { id: "N", conductor: Some("N"), roles: &["in", "out", "bus", "common", "position"] },
	PortType { id: "NMEA2000", conductor: Some("NMEA2000"), roles: &[] },
	PortType { id: "OPEN", conductor: None, roles: &[] },
	PortType { id: "PE", conductor: Some("EARTH"), roles: &["in", "out"] },
	PortType { id: "PV+", conductor: Some("PV+"), roles: &[] },
	PortType { id: "PV-", conductor: Some("PV-"), roles: &[] },
	PortType { id: "SENSE", conductor: Some("SIG"), roles: &[] },
	PortType { id: "SIG", conductor: Some("SIG"), roles: &[] },
	PortType { id: "USB", conductor: Some("USB"), roles: &[] },
	PortType { id: "VE.Bus", conductor: Some("VE.Bus"), roles: &[] },
	PortType { id: "VE.Can", conductor: Some("VE.Can"), roles: &[] },
	PortType { id: "VE.Direct", conductor: Some("VE.Direct"), roles: &[] },
];

pub fn find(id: &str) -> Option<&'static PortType> {
	let at = PORT_TYPES.binary_search_by(|row| row.id.as_bytes().cmp(id.as_bytes())).ok()?;
	Some(&PORT_TYPES[at])
}

/// The conductor of a port of this type, if the type is known and has one.
pub fn conductor_of(id: &str) -> Option<String> {
	find(id)?.conductor.map(str::to_string)
}
