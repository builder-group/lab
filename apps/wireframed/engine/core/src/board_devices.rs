//! How a board's devices split into rows.

use std::ops::Range;

/// The devices on each of `rows`, with `per_row` devices to a full row. Rows past the end of the devices are empty.
pub fn devices_by_row<T>(devices: &[T], per_row: usize, rows: Range<usize>) -> Vec<&[T]> {
	rows.map(|row| &devices[(row * per_row).min(devices.len())..((row + 1) * per_row).min(devices.len())]).collect()
}
