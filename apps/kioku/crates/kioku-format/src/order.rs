//! The order a folder's pages are listed in, kept in their parent: `order:` in the frontmatter of the page that
//! holds them, `trips.md` for the pages in `trips/`, and `order:` in `kioku.yaml` for the top level. It lists the
//! names of the pages, folders and databases in the folder, matched as names compare (`names::fold`). Listed ones
//! come first in that order, and the rest after them in title order; a name that names nothing there is skipped.
//!
//! Title order goes by title without case or accents (`text::fold`), so `Évora` sorts among the E's, whatever the
//! title says, a day such as `2026-12-01` too. Equal titles go by their names. A child without a title sorts by its
//! name.
//!
//! ```
//! use kioku_format::order::{is_by_title, kept, Child};
//!
//! let children = [Child::new("lisbon", "Lisbon"), Child::new("evora", "Évora")];
//! assert_eq!(kept(&["Lisbon".into(), "Gone".into()], &children), ["lisbon"]);
//! assert!(is_by_title(&[Child::new("2026-12-01", "2026-12-01"), children[1].clone(), children[0].clone()]));
//! assert!(!is_by_title(&[children[0].clone(), Child::new("2026-12-01", "2026-12-01")]));
//! ```

use crate::names::fold;
use crate::text;
use std::collections::{HashMap, HashSet};

/// The key that holds the list
pub const KEY: &str = "order";

/// A page, folder or database in a folder, as its order reads it
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Child {
    /// What `order:` lists: a page's file name without `.md`, or a folder's or database's name
    pub name: String,
    /// What title order sorts by: a page's or database's title, a folder's page's, else its name
    pub title: String,
}

impl Child {
    /// A child named `name` with the title `title`
    #[must_use]
    pub fn new(name: impl Into<String>, title: impl Into<String>) -> Child {
        Child {
            name: name.into(),
            title: title.into(),
        }
    }

    fn key(&self) -> TitleKey {
        title_key(&self.name, &self.title)
    }
}

/// Where a child goes in title order: by its loosely folded title, and by its folded name where titles are the same
type TitleKey = (String, String);

fn title_key(name: &str, title: &str) -> TitleKey {
    let title = if title.trim().is_empty() { name } else { title };
    (text::fold(title), fold(name))
}

/// The title keys of `children` by their folded names. A name no child has sorts as its own title.
struct Keys(HashMap<String, TitleKey>);

impl Keys {
    fn of(children: &[Child]) -> Keys {
        Keys(children.iter().map(|c| (fold(&c.name), c.key())).collect())
    }

    fn key(&self, name: &str) -> TitleKey {
        self.0
            .get(&fold(name))
            .cloned()
            .unwrap_or_else(|| title_key(name, name))
    }

    fn is_by_title(&self, names: &[String]) -> bool {
        names
            .windows(2)
            .all(|pair| self.key(&pair[0]) <= self.key(&pair[1]))
    }
}

/// `order` with only the names of `children`, as the children are named, each once
#[must_use]
pub fn kept(order: &[String], children: &[Child]) -> Vec<String> {
    let by_fold: HashMap<String, &String> =
        children.iter().map(|c| (fold(&c.name), &c.name)).collect();
    let mut seen = HashSet::new();
    order
        .iter()
        .filter_map(|name| by_fold.get(&fold(name)).copied())
        .filter(|name| seen.insert(fold(name)))
        .cloned()
        .collect()
}

/// Sorts `items`, what a folder holds, as the folder lists them: the names of `order` first, in its order, then the
/// rest in title order. `child` gives an item's name and title; a page and its folder of subpages share both.
pub fn sort<T>(items: &mut [T], order: &[String], child: impl Fn(&T) -> Child) {
    let mut place = HashMap::new();
    for (i, listed) in order.iter().enumerate() {
        place.entry(fold(listed)).or_insert(i);
    }
    items.sort_by_cached_key(|item| {
        let child = child(item);
        (
            place.get(&fold(&child.name)).copied().unwrap_or(usize::MAX),
            child.key(),
        )
    });
}

/// Whether `children` are in title order, the order of a folder without an `order:`
#[must_use]
pub fn is_by_title(children: &[Child]) -> bool {
    children
        .windows(2)
        .all(|pair| pair[0].key() <= pair[1].key())
}

/// The shortest start of `shown`, the names of a folder's `children` in the order they should be listed in, that
/// gives that order as `order:`: it still holds every name of `listed`, the list before, and the names after it are
/// in title order. So a drop changes the list only by the page it placed and the pages it passed, and the list stays
/// absent while the order is the titles'. See `shortest_by`, which a database view's order shares.
#[must_use]
pub fn shortest<'a>(shown: &'a [String], listed: &[String], children: &[Child]) -> &'a [String] {
    let keys = Keys::of(children);
    shortest_by(shown, listed, |name| keys.key(name))
}

/// The lean rule of every manual order: the shortest start of `shown`, names in the order they should show in, that
/// gives that order as a list whose names come first and the rest after them in the order `key` sorts them, the
/// fallback order. It holds every name of `listed`, the list before, matched as names compare, so a drop changes the
/// list only by the names it placed and those it passed.
///
/// ```
/// use kioku_format::order::shortest_by;
///
/// let shown: Vec<String> = ["c", "a", "b", "d"].map(String::from).into();
/// assert_eq!(shortest_by(&shown, &[], |name| name.clone()), ["c"]);
/// assert_eq!(shortest_by(&shown, &["b".into()], |name| name.clone()), ["c", "a", "b"]);
/// ```
#[must_use]
pub fn shortest_by<'a, K: Ord>(
    shown: &'a [String],
    listed: &[String],
    key: impl Fn(&String) -> K,
) -> &'a [String] {
    let listed: HashSet<String> = listed.iter().map(|name| fold(name)).collect();
    let after_listed = shown
        .iter()
        .rposition(|name| listed.contains(&fold(name)))
        .map_or(0, |at| at + 1);
    let keys: Vec<K> = shown.iter().map(key).collect();
    // Where the names that follow the fallback order to the end start
    let mut sorted_from = shown.len().saturating_sub(1);
    while sorted_from > 0 && keys[sorted_from - 1] <= keys[sorted_from] {
        sorted_from -= 1;
    }
    let end = after_listed.max(sorted_from);
    &shown[..end]
}

/// The names of `children` that `listed` doesn't hold, other than `name`, in title order
#[must_use]
pub fn unlisted(children: &[Child], listed: &[String], name: &str) -> Vec<String> {
    let name = fold(name);
    let listed: HashSet<String> = listed.iter().map(|n| fold(n)).collect();
    let mut rest: Vec<&Child> = children
        .iter()
        .filter(|c| fold(&c.name) != name && !listed.contains(&fold(&c.name)))
        .collect();
    rest.sort_by_cached_key(|child| child.key());
    rest.into_iter().map(|child| child.name.clone()).collect()
}

/// `list` without `name`, and empty when what is left says nothing beyond title order among `children`, so a page
/// moved out, or a drop undone, leaves its parent as it was before. `None` when `list` doesn't hold `name`.
#[must_use]
pub fn without(list: &[String], name: &str, children: &[Child]) -> Option<Vec<String>> {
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
    if Keys::of(children).is_by_title(&shown) {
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

    /// Children whose titles are their names
    fn named(list: &[&str]) -> Vec<Child> {
        list.iter().map(|s| Child::new(*s, *s)).collect()
    }

    #[test]
    fn keeps_only_names_that_are_there_once_as_they_are_named() {
        let children = named(&["Lisbon", "Porto", "Day trips"]);
        assert_eq!(
            kept(&names(&["porto", "Gone", "Lisbon", "PORTO"]), &children),
            names(&["Porto", "Lisbon"])
        );
        // Names match with accents kept
        assert!(kept(&names(&["evora"]), &named(&["Évora"])).is_empty());
    }

    #[test]
    fn sorts_the_listed_names_first_and_the_rest_in_title_order() {
        let mut children = named(&["Faro", "Lisbon", "Évora", "Porto", "2026-12-01"]);
        sort(
            &mut children,
            &names(&["porto", "Gone", "ÉVORA"]),
            Clone::clone,
        );
        let sorted: Vec<&str> = children.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(sorted, ["Porto", "Évora", "2026-12-01", "Faro", "Lisbon"]);
    }

    #[test]
    fn title_order_goes_by_titles_without_case_or_accents_then_by_names() {
        let mut children = vec![
            Child::new("zurich", "Zurich"),
            Child::new("uebersicht", "Übersicht"),
            Child::new("evora", "Évora"),
            Child::new("faro-2", "Faro"),
            Child::new("faro", "Faro"),
            Child::new("untitled", ""),
            Child::new("a-day", "2026-12-01"),
            Child::new("other-day", "2026-11-30"),
        ];
        sort(&mut children, &[], Clone::clone);
        let sorted: Vec<&str> = children.iter().map(|c| c.name.as_str()).collect();
        // Days sort as their titles read, oldest first, as no title is special
        assert_eq!(
            sorted,
            [
                "other-day",
                "a-day",
                "evora",
                "faro",
                "faro-2",
                "uebersicht",
                "untitled",
                "zurich"
            ]
        );
        assert!(is_by_title(&children));
        children.swap(2, 3);
        assert!(!is_by_title(&children));
    }

    #[test]
    fn title_order_treats_dated_titles_as_any_other_and_is_total() {
        let children = named(&["porto", "2026-11-30", "Lisbon", "2026-12-01", "faro"]);
        let rest = unlisted(&children, &[], "");
        assert_eq!(
            rest,
            names(&["2026-11-30", "2026-12-01", "faro", "Lisbon", "porto"])
        );
        assert!(Keys::of(&children).is_by_title(&rest));
        assert!(!is_by_title(&named(&["Lisbon", "2026-12-01"])));
        assert!(!is_by_title(&named(&["2026-12-01", "2026-11-30"])));
        // What `unlisted` leaves out, listed or the name being placed
        assert_eq!(
            unlisted(&children, &names(&["Porto"]), "faro"),
            names(&["2026-11-30", "2026-12-01", "Lisbon"])
        );
    }

    #[test]
    fn the_shortest_list_keeps_the_listed_and_what_isnt_in_title_order() {
        let children = named(&["Porto", "Lisbon", "Faro", "Madeira"]);
        let shown = names(&["Porto", "Lisbon", "Faro", "Madeira"]);
        assert_eq!(
            shortest(&shown, &[], &children),
            names(&["Porto", "Lisbon"])
        );
        assert_eq!(
            shortest(&shown, &names(&["Lisbon"]), &children),
            names(&["Porto", "Lisbon"])
        );
        let by_title = names(&["Faro", "Lisbon"]);
        assert!(shortest(&by_title, &[], &children).is_empty());
        // By titles, not names: `b` titled Alpha comes before `a` titled Beta
        let titled = [Child::new("b", "Alpha"), Child::new("a", "Beta")];
        assert!(shortest(&names(&["b", "a"]), &[], &titled).is_empty());
    }

    #[test]
    fn a_list_without_a_name_is_empty_when_what_is_left_is_title_order() {
        let children = named(&["Faro", "Lisbon", "Porto"]);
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
