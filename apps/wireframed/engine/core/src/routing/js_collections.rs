//! JavaScript's `Map`, `Set` and `Array.prototype.sort`, whose iteration order and NaN handling show in answers.

use std::hash::{BuildHasherDefault, Hasher};

use indexmap::{IndexMap, IndexSet};

/// A JavaScript `Map`: iterates in insertion order, and keeps a key's first position when it is set again.
pub type JsMap<K, V> = IndexMap<K, V, BuildHasherDefault<JsHasher>>;

/// A JavaScript `Set`: iterates in insertion order.
pub type JsSet<K> = IndexSet<K, BuildHasherDefault<JsHasher>>;

/// A number as a `Map` or `Set` key. `-0` is `0` and every NaN is the same key, and what comes back out has been
/// normalized the same way.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct NumberKey(u64);

impl NumberKey {
	pub fn value(self) -> f64 {
		f64::from_bits(self.0)
	}
}

impl From<f64> for NumberKey {
	fn from(value: f64) -> Self {
		Self(if value == 0.0 {
			0
		} else if value.is_nan() {
			f64::NAN.to_bits()
		} else {
			value.to_bits()
		})
	}
}

/// A JavaScript `Set` of numbers.
pub type NumberSet = JsSet<NumberKey>;

/// FxHash, finished with MurmurHash3's mixer. Results never depend on it, since `JsMap` and `JsSet` iterate
/// in insertion order: it's only for speed.
#[derive(Default, Clone, Copy)]
pub struct JsHasher {
	state: u64,
}

const FX_SEED: u64 = 0x517c_c1b7_2722_0a95;

impl JsHasher {
	fn add(&mut self, word: u64) {
		self.state = (self.state.rotate_left(5) ^ word).wrapping_mul(FX_SEED);
	}
}

impl Hasher for JsHasher {
	fn write(&mut self, bytes: &[u8]) {
		let mut chunks = bytes.chunks_exact(8);
		for chunk in &mut chunks {
			let mut word = [0; 8];
			word.copy_from_slice(chunk);
			self.add(u64::from_le_bytes(word));
		}
		let rest = chunks.remainder();
		if !rest.is_empty() {
			let mut word = [0; 8];
			word[..rest.len()].copy_from_slice(rest);
			self.add(u64::from_le_bytes(word));
		}
	}

	fn write_u8(&mut self, value: u8) {
		self.add(u64::from(value));
	}

	fn finish(&self) -> u64 {
		let mut hash = self.state;
		hash = (hash ^ (hash >> 33)).wrapping_mul(0xff51_afd7_ed55_8ccd);
		hash = (hash ^ (hash >> 33)).wrapping_mul(0xc4ce_b9fe_1a85_ec53);
		hash ^ (hash >> 33)
	}
}

/// `array.sort((a, b) => ...)`, as a stable bottom-up merge sort.
///
/// `right_goes_first(right, left)` says whether an element from the later run comes before one from the earlier
/// run. With a comparator that is not a strict weak order (one that sees NaN, say) the result depends on the exact
/// order of comparisons, so that is part of the behaviour: don't replace this with `sort_by`.
pub fn js_sort_by<T: Clone>(items: &mut [T], mut right_goes_first: impl FnMut(&T, &T) -> bool) {
	let len = items.len();
	if len < 2 {
		return;
	}

	let mut source = items.to_vec();
	let mut merged = items.to_vec();
	let mut run = 1;
	while run < len {
		let mut start = 0;
		while start < len {
			let middle = (start + run).min(len);
			let end = (start + run * 2).min(len);
			let (mut left, mut right, mut out) = (start, middle, start);
			while left < middle && right < end {
				if right_goes_first(&source[right], &source[left]) {
					merged[out] = source[right].clone();
					right += 1;
				} else {
					merged[out] = source[left].clone();
					left += 1;
				}
				out += 1;
			}
			while left < middle {
				merged[out] = source[left].clone();
				left += 1;
				out += 1;
			}
			while right < end {
				merged[out] = source[right].clone();
				right += 1;
				out += 1;
			}
			start = end;
		}
		std::mem::swap(&mut source, &mut merged);
		run *= 2;
	}
	items.clone_from_slice(&source);
}

/// `numbers.sort((a, b) => a - b)`. NaN compares false, so it stays put in its run.
pub fn sort_numbers(numbers: &mut [f64]) {
	js_sort_by(numbers, |right, left| right < left);
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn sort_is_stable() {
		let mut pairs = vec![(2, 'a'), (1, 'b'), (2, 'c'), (1, 'd'), (0, 'e')];
		js_sort_by(&mut pairs, |right, left| right.0 < left.0);
		assert_eq!(pairs, vec![(0, 'e'), (1, 'b'), (1, 'd'), (2, 'a'), (2, 'c')]);
	}

	#[test]
	fn map_keeps_first_position() {
		let mut map: JsMap<&str, i32> = JsMap::default();
		map.insert("b", 1);
		map.insert("a", 2);
		map.insert("b", 3);
		assert_eq!(map.iter().map(|(key, value)| (*key, *value)).collect::<Vec<_>>(), vec![("b", 3), ("a", 2)]);
	}
}
