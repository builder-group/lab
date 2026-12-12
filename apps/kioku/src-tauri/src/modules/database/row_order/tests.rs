use super::*;
use serde_json::json;

/// Rows as an ungrouped view without sorts shows them, their fallback order the order given
fn rows(names: &[&str]) -> Placing {
    return grouped(
        &names
            .iter()
            .map(|name| (*name, Value::Null, 0))
            .collect::<Vec<_>>(),
    );
}

/// Rows with their group and tie, in the order the view shows them, each its fallback place by its name
fn grouped(rows: &[(&str, Value, i64)]) -> Placing {
    let mut sorted: Vec<&str> = rows.iter().map(|row| row.0).collect();
    sorted.sort_unstable();
    sorted.dedup();
    return Placing {
        rows: rows
            .iter()
            .map(|(name, group, tie)| Placed {
                name: (*name).to_string(),
                group: group.clone(),
                sub: Value::Null,
                tie: *tie,
                fallback: sorted.iter().position(|n| n == name).unwrap() as i64,
            })
            .collect(),
        names: sorted.iter().map(|name| (*name).to_string()).collect(),
    };
}

fn names(list: &[&str]) -> Vec<String> {
    return list.iter().map(|name| (*name).to_string()).collect();
}

fn drop(moved: &[&str], after: Option<&str>, before: Option<&str>) -> RowDrop {
    return RowDrop {
        moved: names(moved),
        after: after.map(String::from),
        before: before.map(String::from),
        ..RowDrop::default()
    };
}

fn order(placement: Placement) -> Vec<String> {
    return match placement {
        Placement::Order { order } => order,
        Placement::BreaksSort => panic!("the drop breaks the sort"),
    };
}

#[test]
fn a_drop_writes_only_the_rows_it_placed_and_passed() {
    let view = rows(&["a", "b", "c", "d", "e"]);
    // d up between a and b: a stays first by itself, so the list names a and d, and b, c and e follow
    let moved = order(place(&view, &[], &drop(&["d"], Some("a"), Some("b"))));
    assert_eq!(moved, names(&["a", "d"]));
    // A row dropped where the fallback order puts it anyway leaves the list empty
    assert!(order(place(&view, &[], &drop(&["c"], Some("b"), Some("d")))).is_empty());
    // To the top, the row alone
    assert_eq!(
        order(place(&view, &[], &drop(&["e"], None, Some("a")))),
        names(&["e"])
    );
}

#[test]
fn a_drop_keeps_what_the_list_held_and_moves_only_the_row() {
    let view = grouped(&[
        ("c", Value::Null, 0),
        ("a", Value::Null, 0),
        ("b", Value::Null, 0),
        ("d", Value::Null, 0),
    ]);
    let listed = names(&["c", "a"]);
    assert_eq!(
        order(place(&view, &listed, &drop(&["d"], Some("c"), Some("a")))),
        names(&["c", "d", "a"])
    );
    // Several rows land together, in the order they show
    assert_eq!(
        order(place(&view, &listed, &drop(&["b", "d"], None, Some("c")))),
        names(&["b", "d", "c", "a"])
    );
}

#[test]
fn a_drop_leaves_out_names_of_rows_that_are_gone_and_names_twice() {
    let view = rows(&["b", "a", "c"]);
    let listed = names(&["b", "gone", "B", "a"]);
    assert_eq!(
        order(place(&view, &listed, &drop(&["c"], Some("b"), Some("a")))),
        names(&["b", "c", "a"])
    );
}

#[test]
fn a_drop_among_rows_a_sort_ties_writes_their_order() {
    // Sorted by Kind: Fruit ties 1, Grain ties 2
    let view = grouped(&[
        ("apple", Value::Null, 1),
        ("banana", Value::Null, 1),
        ("noodles", Value::Null, 2),
        ("oats", Value::Null, 2),
        ("pasta", Value::Null, 2),
    ]);
    // Oats above Noodles: both Grain
    assert_eq!(
        order(place(
            &view,
            &[],
            &drop(&["oats"], Some("banana"), Some("noodles"))
        )),
        names(&["oats"])
    );
    // Pasta between the two others of its tie
    assert_eq!(
        order(place(
            &view,
            &[],
            &drop(&["pasta"], Some("noodles"), Some("oats"))
        )),
        names(&["noodles", "pasta"])
    );
    // Oats among the fruit, or Apple among the grain, breaks the sort
    assert_eq!(
        place(&view, &[], &drop(&["oats"], Some("apple"), Some("banana"))),
        Placement::BreaksSort
    );
    assert_eq!(
        place(&view, &[], &drop(&["apple"], Some("oats"), Some("pasta"))),
        Placement::BreaksSort
    );
}

#[test]
fn a_drop_in_a_group_places_the_rows_in_that_group_and_keeps_the_others() {
    let todo = json!("Todo");
    let done = json!("Done");
    let view = grouped(&[
        ("c", todo.clone(), 1),
        ("a", todo.clone(), 1),
        ("d", done.clone(), 2),
        ("b", done.clone(), 2),
    ]);
    let listed = names(&["c", "a", "d"]);
    // b into Todo between c and a: its value changes apart from this, and only its place is written
    let into = RowDrop {
        group: todo,
        ..drop(&["b"], Some("c"), Some("a"))
    };
    assert_eq!(
        order(place(&view, &listed, &into)),
        names(&["c", "b", "a", "d"])
    );
    // Within Done, d above b
    let within = RowDrop {
        group: done,
        ..drop(&["d"], None, Some("b"))
    };
    assert_eq!(
        order(place(&view, &listed, &within)),
        names(&["c", "a", "d"])
    );
}

#[test]
fn removing_the_sort_keeps_the_rows_as_they_showed_with_the_drop() {
    // Sorted by price: e, c, a, d, b; the names' order is their fallback
    let mut view = grouped(&[
        ("e", Value::Null, 1),
        ("c", Value::Null, 2),
        ("a", Value::Null, 3),
        ("d", Value::Null, 4),
        ("b", Value::Null, 5),
    ]);
    view.names.push("hidden-by-filter".into());
    let unsort = RowDrop {
        unsort: true,
        ..drop(&["b"], Some("c"), Some("a"))
    };
    // e, c, b, a, d: a and d follow by name after the list
    assert_eq!(
        order(place(&view, &names(&["hidden-by-filter"]), &unsort)),
        names(&["hidden-by-filter", "e", "c", "b"])
    );
}

#[test]
fn a_drop_in_a_view_of_a_thousand_rows_writes_a_few_names() {
    let mut all: Vec<String> = (0..1000).map(|i| format!("row-{i:04}")).collect();
    let view = rows(&all.iter().map(String::as_str).collect::<Vec<_>>());
    // Row 900 up to third place in a view never dragged: the two rows above it and itself
    let up = drop(&["row-0900"], Some("row-0001"), Some("row-0002"));
    let listed = order(place(&view, &[], &up));
    assert_eq!(listed, names(&["row-0000", "row-0001", "row-0900"]));
    // Then, as the view shows it now, row 5 between row 0 and row 1: one name more
    let moved = all.remove(900);
    all.insert(2, moved);
    let view = rows(&all.iter().map(String::as_str).collect::<Vec<_>>());
    let next = drop(&["row-0005"], Some("row-0000"), Some("row-0001"));
    assert_eq!(
        order(place(&view, &listed, &next)),
        names(&["row-0000", "row-0005", "row-0001", "row-0900"])
    );
}

#[test]
fn a_run_goes_into_a_list_beside_the_names_it_has() {
    let list = names(&["x", "b", "y", "d"]);
    assert_eq!(
        with_run(&list, &names(&["a", "b", "c", "d", "e"])),
        names(&["x", "a", "b", "c", "y", "d", "e"])
    );
    assert_eq!(
        with_run(&list, &names(&["p", "q"])),
        names(&["x", "b", "y", "d", "p", "q"])
    );
}
