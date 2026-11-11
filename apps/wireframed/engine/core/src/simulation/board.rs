//! The devices on a distribution board, and the order they sit in. The JS twin is
//! `src/modules/diagram/board.ts`, which has to keep agreeing with this.

use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeviceKind {
	Mcb,
	Rcbo,
	Rcd,
	Spd,
	Isolator,
	Other,
}

impl DeviceKind {
	fn from_name(name: &str) -> DeviceKind {
		match name {
			"mcb" => DeviceKind::Mcb,
			"rcbo" => DeviceKind::Rcbo,
			"rcd" => DeviceKind::Rcd,
			"spd" => DeviceKind::Spd,
			"isolator" => DeviceKind::Isolator,
			_ => DeviceKind::Other,
		}
	}

	fn is_breaker(self) -> bool {
		matches!(self, DeviceKind::Mcb | DeviceKind::Rcbo)
	}
}

/// One entry of a node's `consumerUnitDevices`.
#[derive(Clone, Debug)]
pub struct BoardDevice {
	pub id: String,
	pub label: String,
	pub rated_current: Option<String>,
	pub own_way: Option<bool>,
	pub kind: DeviceKind,
}

impl BoardDevice {
	/// Anything but an object is no device. A field of the wrong type reads as absent.
	fn from_json(value: &Value) -> Option<BoardDevice> {
		value.as_object()?;
		let text = |key: &str| value.get(key).and_then(Value::as_str);
		Some(BoardDevice {
			id: text("id").unwrap_or("").to_string(),
			kind: DeviceKind::from_name(text("type").unwrap_or("")),
			label: text("label").unwrap_or("").to_string(),
			rated_current: text("ratedCurrent").map(str::to_string),
			own_way: value.get("ownWay").and_then(Value::as_bool),
		})
	}
}

/// Devices from the JSON list. Anything but an array is an empty board.
pub fn devices_from_json(value: &Value) -> Vec<BoardDevice> {
	value.as_array().map(|items| items.iter().filter_map(BoardDevice::from_json).collect()).unwrap_or_default()
}

fn of_kind(devices: &[BoardDevice], kind: DeviceKind) -> Vec<&BoardDevice> {
	devices.iter().filter(|device| device.kind == kind).collect()
}

fn breakers(devices: &[BoardDevice]) -> Vec<&BoardDevice> {
	devices.iter().filter(|device| device.kind.is_breaker()).collect()
}

/// An RCD feeding its own circuit straight out, rather than breakers. Unless it says, it does so when the board has no breakers.
pub fn feeds_own_way(device: &BoardDevice, devices: &[BoardDevice]) -> bool {
	device.kind == DeviceKind::Rcd && device.own_way.unwrap_or_else(|| !devices.iter().any(|other| other.kind.is_breaker()))
}

/// Deals `items` into `groups` runs of the same length, so the last can be short or empty.
fn share_out<'a, T>(items: &'a [T], groups: usize) -> Vec<&'a [T]> {
	let groups = groups.max(1);
	let size = items.len().div_ceil(groups);
	(0..groups).map(|index| &items[(index * size).min(items.len())..((index + 1) * size).min(items.len())]).collect()
}

/// The order devices sit on the rail: main switch, surge protection, then each RCD with its breakers.
pub fn rail_order(devices: &[BoardDevice]) -> Vec<&BoardDevice> {
	let (own_way, feeding): (Vec<_>, Vec<_>) = of_kind(devices, DeviceKind::Rcd).into_iter().partition(|device| feeds_own_way(device, devices));
	let breakers = breakers(devices);
	let mut rail = of_kind(devices, DeviceKind::Isolator);
	rail.extend(of_kind(devices, DeviceKind::Spd));
	rail.extend(own_way);
	if feeding.is_empty() {
		rail.extend(breakers);
	} else {
		for (rcd, share) in feeding.iter().zip(share_out(&breakers, feeding.len())) {
			rail.push(rcd);
			rail.extend(share);
		}
	}
	rail
}

/// Devices that each give one outgoing way, in way order.
pub fn way_devices(devices: &[BoardDevice]) -> Vec<&BoardDevice> {
	rail_order(devices).into_iter().filter(|device| device.kind.is_breaker() || feeds_own_way(device, devices)).collect()
}

/// A board takes one main switch, and an RCD feeding breakers is already in that place. A lone RCD on its own way only
/// leaves room if the caller counts existing ways, or there are breakers alongside it.
fn fits_main_switch(devices: &[BoardDevice], existing_ways: u32) -> bool {
	if devices.iter().any(|device| device.kind == DeviceKind::Isolator) {
		return false;
	}
	let residual = of_kind(devices, DeviceKind::Rcd);
	if !residual.iter().all(|device| feeds_own_way(device, devices)) {
		return false;
	}
	residual.is_empty() || existing_ways != 0 || residual.len() != 1 || devices.iter().any(|device| device.kind.is_breaker())
}

/// Breakers an RCD feeds. Without an RCD to name, the ways hang off the main switch. A `None` way is a used port with no device on the rail.
pub struct WayGroup<'d> {
	pub rcd: Option<&'d BoardDevice>,
	pub ways: Vec<Option<&'d BoardDevice>>,
}

/// How the devices on a board feed each other.
pub struct BoardPlan<'d> {
	pub main: Option<&'d BoardDevice>,
	/// Every RCD but the main switch.
	pub other_rcds: Vec<&'d BoardDevice>,
	pub groups: Vec<WayGroup<'d>>,
}

/// `loose_ways` counts used outgoing ports beyond the devices that account for them.
pub fn plan(devices: &[BoardDevice], loose_ways: usize) -> BoardPlan<'_> {
	let rcds = of_kind(devices, DeviceKind::Rcd);
	let feeding: Vec<&BoardDevice> = rcds.iter().copied().filter(|device| !feeds_own_way(device, devices)).collect();
	let main = of_kind(devices, DeviceKind::Isolator).first().copied().or_else(|| {
		if fits_main_switch(devices, loose_ways as u32) {
			return None;
		}
		feeding.first().or(rcds.first()).copied()
	});
	let slots: Vec<Option<&BoardDevice>> = breakers(devices).into_iter().map(Some).chain(std::iter::repeat_n(None, loose_ways)).collect();
	let groups = if feeding.is_empty() {
		vec![WayGroup { rcd: None, ways: slots }]
	} else {
		feeding.iter().zip(share_out(&slots, feeding.len())).map(|(rcd, ways)| WayGroup { rcd: Some(rcd), ways: ways.to_vec() }).collect()
	};
	let other_rcds = rcds.into_iter().filter(|device| main.is_none_or(|main| !std::ptr::eq(*device, main))).collect();
	BoardPlan { main, other_rcds, groups }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BoardRail {
	rail_order: Vec<String>,
	way_devices: Vec<String>,
	own_ways: Vec<String>,
	even_runs: Vec<Vec<String>>,
	fits_main_switch: bool,
}

fn ids(devices: &[&BoardDevice]) -> Vec<String> {
	devices.iter().map(|device| device.id.clone()).collect()
}

pub fn board_rail(devices_json: &str, existing_ways: u32) -> Result<String, String> {
	let value: Value = serde_json::from_str(devices_json).map_err(|error| format!("board_rail: malformed JSON: {error}"))?;
	let devices = devices_from_json(&value);
	let feeding = of_kind(&devices, DeviceKind::Rcd).iter().filter(|device| !feeds_own_way(device, &devices)).count();
	let own_ways = of_kind(&devices, DeviceKind::Rcd);
	let own_ways = own_ways.into_iter().filter(|device| feeds_own_way(device, &devices)).collect::<Vec<_>>();
	let breakers = breakers(&devices);
	let rail = BoardRail {
		rail_order: ids(&rail_order(&devices)),
		way_devices: ids(&way_devices(&devices)),
		own_ways: ids(&own_ways),
		even_runs: share_out(&breakers, feeding).into_iter().map(ids).collect(),
		fits_main_switch: fits_main_switch(&devices, existing_ways),
	};
	serde_json::to_string(&rail).map_err(|error| error.to_string())
}
