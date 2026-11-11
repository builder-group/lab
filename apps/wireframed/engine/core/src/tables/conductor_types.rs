//! Conductor types: what flows in a port's `conductor`. Rows stay sorted: lookups binary-search them.

/// What a conductor is part of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConductorFamily {
	Dc,
	Ac,
	Earth,
	Data,
	Signal,
}

/// Which side of a DC circuit a conductor is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Polarity {
	Positive,
	Negative,
	None,
}

/// One conductor type.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ConductorType {
	pub id: &'static str,
	pub family: ConductorFamily,
	/// When a wire joins two different conductors, the one with the lower rank names it.
	pub rank: u32,
	pub polarity: Polarity,
	/// A live AC conductor. Neutral is not.
	pub is_line: bool,
}

const CONDUCTOR_TYPES: [ConductorType; 18] = [
	ConductorType { id: "DC+", family: ConductorFamily::Dc, rank: 61, polarity: Polarity::Positive, is_line: false },
	ConductorType { id: "DC-", family: ConductorFamily::Dc, rank: 62, polarity: Polarity::Negative, is_line: false },
	ConductorType { id: "EARTH", family: ConductorFamily::Earth, rank: 19, polarity: Polarity::None, is_line: false },
	ConductorType { id: "ETHERNET", family: ConductorFamily::Data, rank: 87, polarity: Polarity::None, is_line: false },
	ConductorType { id: "HDMI", family: ConductorFamily::Data, rank: 89, polarity: Polarity::None, is_line: false },
	ConductorType { id: "L", family: ConductorFamily::Ac, rank: 41, polarity: Polarity::None, is_line: true },
	ConductorType { id: "L1", family: ConductorFamily::Ac, rank: 38, polarity: Polarity::None, is_line: true },
	ConductorType { id: "L2", family: ConductorFamily::Ac, rank: 39, polarity: Polarity::None, is_line: true },
	ConductorType { id: "L3", family: ConductorFamily::Ac, rank: 40, polarity: Polarity::None, is_line: true },
	ConductorType { id: "N", family: ConductorFamily::Ac, rank: 42, polarity: Polarity::None, is_line: false },
	ConductorType { id: "NMEA2000", family: ConductorFamily::Data, rank: 86, polarity: Polarity::None, is_line: false },
	ConductorType { id: "PV+", family: ConductorFamily::Dc, rank: 63, polarity: Polarity::Positive, is_line: false },
	ConductorType { id: "PV-", family: ConductorFamily::Dc, rank: 64, polarity: Polarity::Negative, is_line: false },
	ConductorType { id: "SIG", family: ConductorFamily::Signal, rank: 0, polarity: Polarity::None, is_line: false },
	ConductorType { id: "USB", family: ConductorFamily::Data, rank: 88, polarity: Polarity::None, is_line: false },
	ConductorType { id: "VE.Bus", family: ConductorFamily::Data, rank: 83, polarity: Polarity::None, is_line: false },
	ConductorType { id: "VE.Can", family: ConductorFamily::Data, rank: 84, polarity: Polarity::None, is_line: false },
	ConductorType { id: "VE.Direct", family: ConductorFamily::Data, rank: 85, polarity: Polarity::None, is_line: false },
];

pub fn find(id: &str) -> Option<&'static ConductorType> {
	let at = CONDUCTOR_TYPES.binary_search_by(|row| row.id.as_bytes().cmp(id.as_bytes())).ok()?;
	Some(&CONDUCTOR_TYPES[at])
}
