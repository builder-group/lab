//! Remembering what's worked out from a component's id alone, which sizing and validation ask for over and over. These
//! are lookups, and nothing iterates them, so the hash only has to be fast.

use std::cell::RefCell;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};
use std::thread::LocalKey;

/// FxHash, as in rustc. Fast on short strings, and these keys aren't chosen by an attacker.
#[derive(Clone, Copy, Default)]
pub struct FxHasher(u64);

const SEED: u64 = 0x517c_c1b7_2722_0a95;

impl FxHasher {
	#[inline]
	fn add(&mut self, word: u64) {
		self.0 = (self.0.rotate_left(5) ^ word).wrapping_mul(SEED);
	}
}

impl Hasher for FxHasher {
	#[inline]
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

	#[inline]
	fn write_u8(&mut self, value: u8) {
		self.add(u64::from(value));
	}

	#[inline]
	fn write_u32(&mut self, value: u32) {
		self.add(u64::from(value));
	}

	#[inline]
	fn write_u64(&mut self, value: u64) {
		self.add(value);
	}

	#[inline]
	fn write_usize(&mut self, value: usize) {
		self.add(value as u64);
	}

	#[inline]
	fn finish(&self) -> u64 {
		self.0
	}
}

/// A map for lookups only: its order means nothing.
pub type FxHashMap<K, V> = HashMap<K, V, BuildHasherDefault<FxHasher>>;

pub type ByComponentId<T> = RefCell<FxHashMap<String, T>>;

/// What `work_out` gives for this id, worked out at most once. Ids come from the catalogue and the diagrams a session
/// loads, so this stays small, and nothing in it depends on anything but the id.
#[inline]
pub fn by_component_id<T: Copy>(memo: &'static LocalKey<ByComponentId<T>>, id: &str, work_out: impl FnOnce() -> T) -> T {
	if let Some(found) = memo.with_borrow(|known| known.get(id).copied()) {
		return found;
	}
	let found = work_out();
	memo.with_borrow_mut(|known| known.insert(id.to_string(), found));
	found
}
