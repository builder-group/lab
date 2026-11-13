//! What's worked out once from a view of a diagram: its netlist and the slower questions asked of it again and again.
//!
//! Analysis takes a `DiagramView` and asks `of` for what's known about it, so a question asked inside a scope, however deep,
//! finds the work already done, and outside any scope everything is simply worked out afresh. A session keeps a cache for each
//! of its views, and an export opens one (`session::with_working`, `session::with_electrical`), so what one export works out is
//! there for the next. An export that opens none (`session::with`) must stay that way, because of what follows.
//!
//! An entry is found only by the very same two slices, which are borrowed for as long as the scope lasts and so can't change.
//! Copies of a diagram are other slices. But this isn't only a matter of speed: once a cache has built its netlist, `wire_ends`
//! reads open wires as the netlist named them, so whether and when the netlist gets built changes answers: see `wire_ends`.
//! So moving or adding a call of `ViewCache::netlist` can change results, and memos here hold whatever was worked out first.

use std::cell::{OnceCell, RefCell};
use std::collections::BTreeSet;
use std::rc::Rc;

use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::DiagramView;
use crate::memo::FxHashMap;
use crate::sizing::design_current::DesignCurrent;
use crate::sizing::netlist::{Netlist, WireClass, WireProtection};
use crate::wire_sizing::effective_voltage::EffectiveVoltage;

pub struct ViewCache<'a> {
	view: DiagramView<'a>,
	netlist: OnceCell<Netlist<'a>>,
	/// Where the first node of each id comes.
	node_positions: OnceCell<FxHashMap<&'a str, usize>>,
	/// The wires on each node id, in order, with a wire looped back onto a node there once.
	wires_on_nodes: OnceCell<FxHashMap<&'a str, Vec<usize>>>,
	pub system_voltage: OnceCell<f64>,
	pub vehicle_batteries: OnceCell<BTreeSet<String>>,
	/// `design_current` by wire position and everything else it depends on. Without it, cycles of wires take exponential time.
	pub design_currents: RefCell<FxHashMap<DesignKey, DesignCurrent>>,
	/// By wire position and the fallback voltage's bits.
	pub effective_voltages: RefCell<FxHashMap<(usize, u64), EffectiveVoltage>>,
	pub protections: RefCell<FxHashMap<usize, WireProtection<'a>>>,
}

/// Everything `design_current` depends on besides the view: the wire's position, the voltage, whether it's a ground, the
/// buffers (each as bits, the third as 0 or 1 in with the second) and the wires it can't ask about.
pub type DesignKey = (usize, u64, bool, [u64; 2], bool, Vec<String>);

impl<'a> ViewCache<'a> {
	fn new(view: DiagramView<'a>) -> ViewCache<'a> {
		ViewCache {
			view,
			netlist: OnceCell::new(),
			node_positions: OnceCell::new(),
			wires_on_nodes: OnceCell::new(),
			system_voltage: OnceCell::new(),
			vehicle_batteries: OnceCell::new(),
			design_currents: RefCell::default(),
			effective_voltages: RefCell::default(),
			protections: RefCell::default(),
		}
	}

	pub fn netlist(&self) -> &Netlist<'a> {
		self.netlist.get_or_init(|| Netlist::new(self.view))
	}

	/// Where this very wire, not one of its copies, comes in the view.
	pub fn position_of(&self, wire: &Wire) -> Option<usize> {
		position_in(self.view.wires, wire)
	}

	pub(crate) fn is_for(&self, view: DiagramView<'_>) -> bool {
		std::ptr::eq(self.view.nodes, view.nodes) && std::ptr::eq(self.view.wires, view.wires)
	}
}

/// Where this very item comes in the slice, without looking through it.
pub fn position_in<T>(items: &[T], item: &T) -> Option<usize> {
	let offset = (item as *const T as usize).wrapping_sub(items.as_ptr() as usize);
	(offset < std::mem::size_of_val(items) && offset % std::mem::size_of::<T>() == 0).then(|| offset / std::mem::size_of::<T>())
}

thread_local! {
	/// The caches in force, innermost last.
	static IN_FORCE: RefCell<Vec<Rc<ViewCache<'static>>>> = const { RefCell::new(Vec::new()) };
}

/// A cache with its lifetime forgotten, so the stack and a session can hold it.
///
/// # Safety
/// Whoever holds the result must keep the view's slices alive and unchanged for as long as it can be found.
pub(crate) unsafe fn forget_lifetime(view: DiagramView<'_>) -> Rc<ViewCache<'static>> {
	// SAFETY: only the lifetime changes. The caller keeps what it refers to alive.
	unsafe { std::mem::transmute::<Rc<ViewCache<'_>>, Rc<ViewCache<'static>>>(Rc::new(ViewCache::new(view))) }
}

/// The cache in force for this view, if any.
pub fn in_force<'a>(view: DiagramView<'a>) -> Option<Rc<ViewCache<'a>>> {
	IN_FORCE.with_borrow(|caches| {
		let found = caches.iter().rev().find(|cache| cache.is_for(view))?;
		// SAFETY: its view is these same two slices, which the caller has for 'a, and all it holds refers into them.
		Some(unsafe { std::mem::transmute::<Rc<ViewCache<'static>>, Rc<ViewCache<'a>>>(Rc::clone(found)) })
	})
}

/// The cache in force for this view, or else a new one that goes when the caller is done with it.
pub fn of<'a>(view: DiagramView<'a>) -> Rc<ViewCache<'a>> {
	in_force(view).unwrap_or_else(|| Rc::new(ViewCache::new(view)))
}

/// What the netlist has settled about this very wire, if the cache in force for these nodes that holds it has built its
/// netlist. This is why a wire's ends can read differently once something has asked for the netlist: see `wire_ends`. A cache that
/// holds the wire but hasn't built its netlist answers nothing, and an empty list of nodes has no cache.
pub(crate) fn settled_class<'a>(nodes: &'a [DiagramNode], wire: &'a Wire) -> Option<WireClass<'a>> {
	if nodes.is_empty() {
		return None;
	}
	IN_FORCE.with_borrow(|caches| {
		let cache = caches.iter().rev().find(|cache| std::ptr::eq(cache.view.nodes, nodes) && cache.position_of(wire).is_some())?;
		let class = *cache.netlist.get()?.class_of(wire)?;
		// SAFETY: it refers into these same nodes and this same wire, which the caller has for 'a.
		Some(unsafe { std::mem::transmute::<WireClass<'static>, WireClass<'a>>(class) })
	})
}

/// The first node with this id, without going through them if a cache for these nodes is in force.
pub fn first_node<'a>(nodes: &'a [DiagramNode], id: &str) -> Option<&'a DiagramNode> {
	let indexed = IN_FORCE.with_borrow(|caches| {
		let cache = caches.iter().rev().find(|cache| std::ptr::eq(cache.view.nodes, nodes))?;
		let positions = cache.node_positions.get_or_init(|| {
			let mut positions = FxHashMap::with_capacity_and_hasher(nodes.len(), Default::default());
			for (position, node) in cache.view.nodes.iter().enumerate() {
				positions.entry(node.id.as_str()).or_insert(position);
			}
			positions
		});
		Some(positions.get(id).copied())
	});
	match indexed {
		Some(position) => position.map(|position| &nodes[position]),
		None => nodes.iter().find(|node| node.id == id),
	}
}

/// Has the cache in force for these wires, if any, build its netlist.
pub(crate) fn build_netlist_of(wires: &[Wire]) {
	IN_FORCE.with_borrow(|caches| {
		if let Some(cache) = caches.iter().rev().find(|cache| std::ptr::eq(cache.view.wires, wires)) {
			cache.netlist();
		}
	});
}

/// `netlist::wires_touching`, if a cache for these wires is in force.
pub fn wires_on_node<'a>(wires: &'a [Wire], node_id: &str) -> Option<Vec<&'a Wire>> {
	IN_FORCE.with_borrow(|caches| {
		let cache = caches.iter().rev().find(|cache| std::ptr::eq(cache.view.wires, wires))?;
		let on_nodes = cache.wires_on_nodes.get_or_init(|| {
			let mut on_nodes: FxHashMap<&str, Vec<usize>> = FxHashMap::default();
			for (position, wire) in cache.view.wires.iter().enumerate() {
				on_nodes.entry(wire.source_node_id.as_str()).or_default().push(position);
				if wire.target_node_id != wire.source_node_id {
					on_nodes.entry(wire.target_node_id.as_str()).or_default().push(position);
				}
			}
			on_nodes
		});
		Some(on_nodes.get(node_id).map_or_else(Vec::new, |found| found.iter().map(|&position| &wires[position]).collect()))
	})
}

/// Takes these caches out of force however the scope ends.
struct Scope(usize);

impl Drop for Scope {
	fn drop(&mut self) {
		IN_FORCE.with_borrow_mut(|caches| caches.truncate(self.0));
	}
}

/// Runs `body` with these caches in force. See `forget_lifetime` for what's owed for them.
pub(crate) fn with_caches<R>(held: &[Rc<ViewCache<'static>>], body: impl FnOnce() -> R) -> R {
	let scope = Scope(IN_FORCE.with_borrow_mut(|caches| {
		let depth = caches.len();
		caches.extend(held.iter().cloned());
		depth
	}));
	let result = body();
	drop(scope);
	result
}

/// Runs `body` with this cache in force, unless one for its view already is. Nothing is in force for an empty list of nodes.
pub fn open<'a, R>(cache: &Rc<ViewCache<'a>>, body: impl FnOnce() -> R) -> R {
	if cache.view.nodes.is_empty() || in_force(cache.view).is_some() {
		return body();
	}
	// SAFETY: only the lifetime changes, and the cache leaves the stack before this returns, within 'a.
	let held = unsafe { std::mem::transmute::<Rc<ViewCache<'a>>, Rc<ViewCache<'static>>>(Rc::clone(cache)) };
	with_caches(std::slice::from_ref(&held), body)
}

/// Runs `body` with a cache open for this view and its netlist built, which is how a question gets the open wires named. For
/// tests of what's answered in that state.
pub fn with_netlist_built<R>(view: DiagramView<'_>, body: impl FnOnce() -> R) -> R {
	scoped(view, || {
		of(view).netlist();
		body()
	})
}

/// A new cache for this view, for whoever will open it more than once.
pub fn new_cache(view: DiagramView<'_>) -> Rc<ViewCache<'_>> {
	Rc::new(ViewCache::new(view))
}

/// Runs `body` with a new cache in force for this view, unless it has one already. For a pass over a copy of a diagram.
pub fn scoped<R>(view: DiagramView<'_>, body: impl FnOnce() -> R) -> R {
	if view.nodes.is_empty() || in_force(view).is_some() {
		return body();
	}
	// SAFETY: `view` is borrowed until this returns, and the scope ends before that.
	let cache = unsafe { forget_lifetime(view) };
	with_caches(std::slice::from_ref(&cache), body)
}
