//! Loaded diagrams, by handle. A handle's model never changes once loaded. What's worked out from it does accumulate, and an answer can
//! depend on it: see `view_cache`.
//!
//! Each session keeps two views. `diagram` is what was loaded, and `working` has multi-way holders and relay cases
//! split into a node per position. Most analysis reads `working`, while a few exports read `diagram`.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use crate::diagram::{Diagram, Wire};
use crate::diagram_cache::view_cache::{self, ViewCache};
use crate::diagram_cache::{self, DiagramCache, DiagramView};
use crate::fuse_positions::{self, PositionNode, Split};
use crate::validation::issue::Issue;
use crate::{position_names, relay_positions};

/// One loaded diagram and what is worked out from it up front.
pub struct Session {
	/// What's been worked out from the working and electrical views, kept from one export to the next. They
	/// refer into the diagrams and lists below, whose contents stay where they are and never change once loaded. Moving a
	/// `Session` doesn't move them. Declared first, so these go first.
	view_caches: Vec<Rc<ViewCache<'static>>>,
	/// The rules' last findings and the options they ran under. See `validation::run_rules`.
	pub last_validation: RefCell<Option<(String, Vec<Issue>)>>,
	pub diagram: Diagram,
	/// Set if anything was split. See `working()`.
	split: Option<Diagram>,
	/// The nodes that splitting made, with how to name them to the user.
	pub positions: Vec<PositionNode>,
	/// The working wires without plain ground links, if there are any to leave out. See `electrical()`.
	electrical_wires: Option<Vec<Wire>>,
	pub cache: DiagramCache,
}

impl Session {
	pub fn new(diagram: Diagram) -> Session {
		let (split, positions) = split_positions(&diagram).map_or((None, Vec::new()), |(split, positions)| (Some(split), positions));
		let working = split.as_ref().unwrap_or(&diagram);
		let cache = DiagramCache::new(working);
		let electrical_wires = working
			.wires
			.iter()
			.any(|wire| diagram_cache::is_plain_ground_link(&working.nodes, wire))
			.then(|| working.wires.iter().filter(|wire| !diagram_cache::is_plain_ground_link(&working.nodes, wire)).cloned().collect());
		let mut session = Session { view_caches: Vec::new(), last_validation: RefCell::new(None), diagram, split, positions, electrical_wires, cache };
		let working = DiagramView::from(session.working());
		let electrical = session.electrical();
		// SAFETY: see `view_caches`. Nothing has a way to change a session's diagram or lists, and the caches go first.
		let mut caches = vec![unsafe { view_cache::forget_lifetime(working) }];
		if !std::ptr::eq(working.wires, electrical.wires) {
			// SAFETY: as above.
			caches.push(unsafe { view_cache::forget_lifetime(electrical) });
		}
		session.view_caches = caches;
		session
	}

	/// Whether loading split anything.
	pub fn is_split(&self) -> bool {
		self.split.is_some()
	}

	/// The diagram as analysis sees it.
	pub fn working(&self) -> &Diagram {
		self.split.as_ref().unwrap_or(&self.diagram)
	}

	/// The working diagram, as questions about the electrical system see it: a wire that only says ground and negative
	/// are common isn't in it.
	pub fn electrical(&self) -> DiagramView<'_> {
		let working = self.working();
		DiagramView { nodes: &working.nodes, wires: self.electrical_wires.as_deref().unwrap_or(&working.wires) }
	}

	/// A finished JSON result, with what it says about split positions put back in terms of the canvas. A session that
	/// split nothing has nothing to rename, whatever the text contains.
	/// Runs `read` with this session's cache for a view open, unless it's open already. Nothing is open for an empty list of
	/// nodes. See `view_cache`.
	pub fn open<R>(&self, view: DiagramView<'_>, read: impl FnOnce() -> R) -> R {
		if view.nodes.is_empty() || view_cache::in_force(view).is_some() {
			return read();
		}
		let cache = self.view_caches.iter().find(|cache| cache.is_for(view)).expect("a session has a cache for each of its views");
		view_cache::with_caches(std::slice::from_ref(cache), read)
	}

	pub fn name_positions(&self, json: String) -> String {
		if self.is_split() { position_names::rename_positions(&self.positions, json) } else { json }
	}

	/// A finished list of what's changed on boards, with changes to split positions put back on their holders.
	pub fn name_board_fuses(&self, json: String) -> String {
		if self.is_split() { fuse_positions::restore_holder_fuses(&self.positions, json) } else { json }
	}
}

/// Fuse holders are split first, then relay cases from what that left, so a case can't lose studs to a later pass.
fn split_positions(diagram: &Diagram) -> Option<(Diagram, Vec<PositionNode>)> {
	let mut split = Split::default();
	let mut nodes = diagram.nodes.clone();
	for (original, holder) in diagram.nodes.iter().zip(&mut nodes) {
		fuse_positions::split_holder(original, holder, &diagram.wires, &mut split);
	}
	let mut removed = HashSet::new();
	for node in &nodes {
		if relay_positions::split_case(node, &mut split) {
			removed.insert(node.id.clone());
		}
	}
	nodes.retain(|node| !removed.contains(&node.id));
	fuse_positions::apply(nodes, &diagram.wires, split)
}

#[derive(Default)]
struct Sessions {
	by_handle: HashMap<u32, Session>,
	next_handle: u32,
}

thread_local! {
	static SESSIONS: RefCell<Sessions> = RefCell::new(Sessions::default());
}

/// Parses a diagram and stores it. The error is serde's text, which callers prefix with the export's name.
pub fn load(json: &str) -> Result<u32, String> {
	let diagram: Diagram = serde_json::from_str(json).map_err(|error| error.to_string())?;
	Ok(insert(Session::new(diagram)))
}

/// Stores a session and returns its handle. Handles count up from 1 and are not reused until they wrap.
pub fn insert(session: Session) -> u32 {
	SESSIONS.with_borrow_mut(|sessions| {
		let handle = sessions.next_handle.max(1);
		sessions.next_handle = handle.wrapping_add(1);
		sessions.by_handle.insert(handle, session);
		handle
	})
}

/// Forgets a session. Unknown handles are ignored, so freeing twice is harmless.
pub fn remove(handle: u32) {
	SESSIONS.with_borrow_mut(|sessions| {
		sessions.by_handle.remove(&handle);
	});
}

pub fn count() -> u32 {
	SESSIONS.with_borrow(|sessions| sessions.by_handle.len() as u32)
}

/// Runs `read` on a session with no cache open. `None` if the handle isn't loaded. Exports turn that into their own error message.
pub fn with<T>(handle: u32, read: impl FnOnce(&Session) -> T) -> Option<T> {
	SESSIONS.with_borrow(|sessions| sessions.by_handle.get(&handle).map(read))
}

/// `with`, with the session's cache for the working view open.
pub fn with_working<T>(handle: u32, read: impl FnOnce(&Session) -> T) -> Option<T> {
	with(handle, |session| session.open(session.working().into(), || read(session)))
}

/// `with`, with the session's cache for the electrical view open.
pub fn with_electrical<T>(handle: u32, read: impl FnOnce(&Session) -> T) -> Option<T> {
	with(handle, |session| session.open(session.electrical(), || read(session)))
}
