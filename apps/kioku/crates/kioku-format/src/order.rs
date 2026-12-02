//! The order a folder's pages are listed in, kept in their parent: `order:` in the frontmatter of the page that
//! holds them, `trips.md` for the pages in `trips/`, and `order:` in `kioku.yaml` for the top level. It lists the
//! names of the pages, folders and databases in the folder. Listed ones come first in that order, and the rest after
//! them in title order; a name that names nothing there is skipped.
//!
//! Title order puts dated names, such as a journal's `2026-12-01`, first and newest first, then the others by name
//! as names compare.
//!
//! ```
//! use kioku_format::order::{is_by_title, kept};
//!
//! let children = ["Lisbon".to_string(), "Porto".to_string()];
//! assert_eq!(kept(&["porto".into(), "Gone".into()], &children), ["Porto"]);
//! assert!(is_by_title(&["2026-12-01".into(), "2026-11-30".into(), "Lisbon".into()]));
//! ```

use crate::names::fold;
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

/// The key that holds the list
pub const KEY: &str = "order";

/// Where a name goes in title order: dated names first, newest first, then the others by their folded name
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum TitleKey {
    Dated(Reverse<String>),
    Other(String),
}

fn title_key(name: &str) -> TitleKey {
    if is_dated(name) {
        TitleKey::Dated(Reverse(name.to_string()))
    } else {
        TitleKey::Other(fold(name))
    }
}

/// `order` with only the names of `children`, as the children are named, each once. A name matches as names compare
/// (`names::fold`): without case, keeping accents.
#[must_use]
pub fn kept(order: &[String], children: &[String]) -> Vec<String> {
    let by_fold: HashMap<String, &String> = children.iter().map(|c| (fold(c), c)).collect();
    let mut seen = HashSet::new();
    order
        .iter()
        .filter_map(|name| by_fold.get(&fold(name)).copied())
        .filter(|name| seen.insert(fold(name)))
        .cloned()
        .collect()
}

/// Sorts `items`, what a folder holds, as the folder lists them: the names of `order` first, in its order, then the
/// rest in title order. `name` gives an item's name; a page and its folder of subpages share one.
pub fn sort<T>(items: &mut [T], order: &[String], name: impl Fn(&T) -> &str) {
    let mut place = HashMap::new();
    for (i, listed) in order.iter().enumerate() {
        place.entry(fold(listed)).or_insert(i);
    }
    items.sort_by_cached_key(|item| {
        let name = name(item);
        (
            place.get(&fold(name)).copied().unwrap_or(usize::MAX),
            title_key(name),
        )
    });
}

/// Whether the names are in title order, the order of a folder without an `order:`
#[must_use]
pub fn is_by_title(names: &[String]) -> bool {
    names
        .windows(2)
        .all(|pair| title_key(&pair[0]) <= title_key(&pair[1]))
}

fn is_dated(name: &str) -> bool {
    let bytes = name.as_bytes();
    bytes.len() > 4 && bytes[..4].iter().all(u8::is_ascii_digit) && bytes[4] == b'-'
}

/// The shortest start of `shown`, a folder's names in the order they should be listed in, that gives that order
/// as `order:`: it still holds every name of `listed`, the list before, and the names after it are in title order.
/// So a drop changes the list only by the page it placed and the pages it passed, and the list stays absent while
/// the order is the titles'.
#[must_use]
pub fn shortest<'a>(shown: &'a [String], listed: &[String]) -> &'a [String] {
    let listed: HashSet<String> = listed.iter().map(|name| fold(name)).collect();
    let mut end = shown
        .iter()
        .rposition(|name| listed.contains(&fold(name)))
        .map_or(0, |at| at + 1);
    while !is_by_title(&shown[end..]) {
        end += 1;
    }
    &shown[..end]
}

/// The names of `children` that `listed` doesn't hold, other than `name`, in title order
#[must_use]
pub fn unlisted(children: &[String], listed: &[String], name: &str) -> Vec<String> {
    let name = fold(name);
    let listed: HashSet<String> = listed.iter().map(|n| fold(n)).collect();
    let mut rest: Vec<String> = children
        .iter()
        .filter(|c| fold(c) != name && !listed.contains(&fold(c)))
        .cloned()
        .collect();
    rest.sort_by_cached_key(|name| title_key(name));
    rest
}

/// `list` without `name`, and empty when what is left says nothing beyond title order among `children`, so a page
/// moved out, or a drop undone, leaves its parent as it was before. `None` when `list` doesn't hold `name`.
#[must_use]
pub fn without(list: &[String], name: &str, children: &[String]) -> Option<Vec<String>> {
    let name = fold(name);
    let kept: Vec<String> = list.iter().filter(|n| fold(n) != name).cloned().collect();
    if kept.len() == list.len() {
        return None;
    }
    let rest = unlisted(children, &kept, &name);
    let shown: Vec<String> = self::kept(&kept, children)
        .into_iter()
        .chain(rest)
        .collect();
    if is_by_title(&shown) {
        return Some(Vec::new());
    }
    Some(kept)
}

/// `order` with `from` named `to`, `None` when it doesn't list `from`
#[must_use]
pub fn renamed(order: &[String], from: &str, to: &str) -> Option<Vec<String>> {
    let from = fold(from);
    if !order.iter().any(|name| fold(name) == from) {
        return None;
    }
    Some(
        order
            .iter()
            .map(|name| {
                if fold(name) == from {
                    to.to_string()
                } else {
                    name.clone()
                }
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn keeps_only_names_that_are_there_once_as_they_are_named() {
        let children = names(&["Lisbon", "Porto", "Day trips"]);
        assert_eq!(
            kept(&names(&["porto", "Gone", "Lisbon", "PORTO"]), &children),
            names(&["Porto", "Lisbon"])
        );
    }

    #[test]
    fn sorts_the_listed_names_first_and_the_rest_in_title_order() {
        let mut children = names(&["Faro", "Lisbon", "Évora", "Porto", "2026-12-01"]);
        sort(&mut children, &names(&["porto", "Gone", "ÉVORA"]), |name| {
            name
        });
        assert_eq!(
            children,
            names(&["Porto", "Évora", "2026-12-01", "Faro", "Lisbon"])
        );
    }

    #[test]
    fn title_order_lists_dated_names_first_and_newest_first_and_is_total() {
        let children = names(&["porto", "2026-11-30", "Lisbon", "2026-12-01", "faro"]);
        let rest = unlisted(&children, &[], "");
        assert_eq!(
            rest,
            names(&["2026-12-01", "2026-11-30", "faro", "Lisbon", "porto"])
        );
        assert!(is_by_title(&rest));
        assert!(!is_by_title(&names(&["Lisbon", "2026-12-01"])));
        // What `unlisted` leaves out, listed or the name being placed
        assert_eq!(
            unlisted(&children, &names(&["Porto"]), "faro"),
            names(&["2026-12-01", "2026-11-30", "Lisbon"])
        );
    }

    #[test]
    fn the_shortest_list_keeps_the_listed_and_what_isnt_in_title_order() {
        let shown = names(&["Porto", "Lisbon", "Faro", "Madeira"]);
        assert_eq!(shortest(&shown, &[]), names(&["Porto", "Lisbon"]));
        assert_eq!(
            shortest(&shown, &names(&["Lisbon"])),
            names(&["Porto", "Lisbon"])
        );
        let by_title = names(&["Faro", "Lisbon"]);
        assert!(shortest(&by_title, &[]).is_empty());
    }

    #[test]
    fn a_list_without_a_name_is_empty_when_what_is_left_is_title_order() {
        let children = names(&["Faro", "Lisbon", "Porto"]);
        assert_eq!(
            without(&names(&["Porto", "Faro"]), "porto", &children),
            Some(Vec::new())
        );
        assert_eq!(
            without(&names(&["Porto", "Lisbon", "Faro"]), "Lisbon", &children),
            Some(names(&["Porto", "Faro"]))
        );
        assert_eq!(without(&names(&["Porto"]), "Gone", &children), None);
    }

    #[test]
    fn renames_an_entry_matched_without_case() {
        let order = names(&["Lisbon", "Porto"]);
        assert_eq!(
            renamed(&order, "lisbon", "Lisboa"),
            Some(names(&["Lisboa", "Porto"]))
        );
        assert_eq!(renamed(&order, "Faro", "Lagos"), None);
    }
}
