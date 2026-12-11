use super::*;
use crate::modules::pages::apply::{self, Author, Done, Op};
use crate::modules::testing;
use serde_json::json;

const BOOKS: &str = "\
# Books I read
title: Reading list
properties:
  - name: Status
    type: select
    options: [To read, Reading, Done]
  - name: Finished on # the day
    type: date
  - name: Rating
    type: number
    format: percent

views:
  - name: All books
    columns: [Status, Rating]
    widths:
      Rating: 90
  - name: Finished
    filter:
      - property: Status
        is: Done
      - any:
          - property: Rating
            at_least: 3
          - property: Finished on
            after: today
    sort:
      - property: Rating
        direction: descending
    group_by: Rating
    calculate:
      Rating: average
";

/// `edit` of `BOOKS` in a workspace that has it as `Books`
fn edited(edit: DatabaseEdit) -> Result<String, String> {
    return edited_in(BOOKS, edit);
}

fn edited_in(text: &str, edit: DatabaseEdit) -> Result<String, String> {
    let (dir, root) = testing::workspace();
    testing::write_text(root, "Books/database.yaml".into(), text.into()).unwrap();
    let schemas = Schemas::load(dir.path()).unwrap();
    return in_file(text, "Books", &schemas, &edit);
}

fn edit(value: serde_json::Value) -> DatabaseEdit {
    return serde_json::from_value(value).unwrap();
}

// MARK: - Properties

#[test]
fn a_new_property_goes_last_and_a_status_starts_with_notions_options() {
    let out = edited(edit(
        json!({ "kind": "addProperty", "name": "Stage", "type": "status" }),
    ))
    .unwrap();
    let added = "    format: percent\n  - name: Stage\n    type: status\n    options:\n      - { name: Not started, group: todo }\n      - { name: In progress, group: doing }\n      - { name: Done, group: done }\n";
    assert_eq!(out, BOOKS.replace("    format: percent\n", added));

    let relation = edit(json!({
        "kind": "addProperty", "name": "Author", "type": "relation",
        "settings": { "database": "People", "reverse": null }
    }));
    let out = edited(relation).unwrap();
    assert!(out.contains("  - name: Author\n    type: relation\n    database: People\n\nviews:"));
}

#[test]
fn a_name_the_database_or_its_title_has_or_the_format_keeps_is_refused() {
    for name in ["Rating", "Name", "title", "$theme", " Rating"] {
        let added = edited(edit(
            json!({ "kind": "addProperty", "name": name, "type": "text" }),
        ));
        assert!(added.is_err(), "{name}");
    }
}

#[test]
fn a_duplicate_goes_right_after_its_property() {
    let out = edited(edit(
        json!({ "kind": "duplicateProperty", "name": "Status", "copy": "Status 2" }),
    ))
    .unwrap();
    let copy = "    options: [To read, Reading, Done]\n  - name: Status 2\n    type: select\n    options: [To read, Reading, Done]\n";
    assert_eq!(
        out,
        BOOKS.replacen("    options: [To read, Reading, Done]\n", copy, 1)
    );
}

#[test]
fn a_new_type_carries_options_over_and_drops_what_it_doesnt_read() {
    let status = edit(json!({ "kind": "setProperty", "name": "Status", "type": "status" }));
    let out = edited(status).unwrap();
    assert!(out.contains(
        "    type: status\n    options:\n      - { name: To read, group: todo }\n      - { name: Reading, group: todo }\n      - { name: Done, group: todo }\n"
    ));
    let text = edit(json!({ "kind": "setProperty", "name": "Rating", "type": "text" }));
    let out = edited(text).unwrap();
    assert_eq!(
        out,
        BOOKS.replace(
            "    type: number\n    format: percent\n",
            "    type: text\n"
        )
    );
    // A date keeps its date format into a created time, a number doesn't
    let created = edit(
        json!({ "kind": "setProperty", "name": "Finished on", "type": "created", "settings": { "format": "iso" } }),
    );
    let out = edited(created).unwrap();
    assert!(out.contains("  - name: Finished on # the day\n    type: created\n    format: iso\n"));
}

#[test]
fn settings_are_set_and_taken_out_in_their_lines() {
    let currency = edit(json!({
        "kind": "setProperty", "name": "Rating",
        "settings": { "format": "currency", "currency": "EUR" }
    }));
    let out = edited(currency).unwrap();
    assert!(out.contains("    format: currency\n    currency: EUR\n\nviews:"));
    let plain =
        edit(json!({ "kind": "setProperty", "name": "Rating", "settings": { "format": null } }));
    assert_eq!(
        edited(plain).unwrap(),
        BOOKS.replace("    format: percent\n", "")
    );
}

#[test]
fn options_keep_their_form_and_one_with_a_color_is_written_in_flow_style() {
    let added = edit(json!({
        "kind": "setProperty", "name": "Status",
        "options": [{ "name": "To read" }, { "name": "Reading" }, { "name": "Done" }, { "name": "Gave up" }]
    }));
    assert_eq!(
        edited(added).unwrap(),
        BOOKS.replace(
            "[To read, Reading, Done]",
            "[To read, Reading, Done, Gave up]"
        )
    );
    let colored = edit(json!({
        "kind": "setProperty", "name": "Status",
        "options": [{ "name": "To read" }, { "name": "Reading", "color": "blue" }, { "name": "Done" }]
    }));
    assert!(edited(colored).unwrap().contains(
        "    options:\n      - To read\n      - { name: Reading, color: blue }\n      - Done\n"
    ));
}

#[test]
fn a_removed_property_leaves_every_view_naming_it() {
    let out = edited(edit(json!({ "kind": "removeProperty", "name": "Rating" }))).unwrap();
    let expected = BOOKS
        .replace(
            "  - name: Rating\n    type: number\n    format: percent\n",
            "",
        )
        .replace("[Status, Rating]", "[Status]")
        .replace("    widths:\n      Rating: 90\n", "")
        .replace(
            "          - property: Rating\n            at_least: 3\n",
            "",
        )
        .replace(
            "    sort:\n      - property: Rating\n        direction: descending\n",
            "",
        )
        .replace("    group_by: Rating\n", "")
        .replace("    calculate:\n      Rating: average\n", "");
    assert_eq!(out, expected);
}

#[test]
fn a_removal_names_the_rollups_and_formulas_it_breaks_and_writes_only_its_file() {
    let (dir, root) = testing::workspace();
    let films = "properties:\n  - name: Director\n    type: relation\n    database: People\n    reverse: Directed\n  - name: Director rating\n    type: rollup\n    relation: Director\n    property: Rating\n    function: average\n  - name: Score\n    type: formula\n    formula: prop(\"Director\").map(current.prop(\"Rating\")).sum()\n  - name: Rating\n    type: number\n";
    let people = "properties:\n  - name: Rating\n    type: number\n  - name: Films\n    type: rollup\n    relation: Directed\n    property: title\n    function: count\n";
    testing::write_text(root.clone(), "People/database.yaml".into(), people.into()).unwrap();
    testing::write_text(root.clone(), "Films/database.yaml".into(), films.into()).unwrap();
    let remove = |database: &str, name: &str| {
        let op = Op::EditDatabase {
            database: database.into(),
            edit: Box::new(DatabaseEdit::RemoveProperty { name: name.into() }),
        };
        return apply::apply_one(dir.path(), &Author::You, op).unwrap();
    };
    let broken = |done: Done| match done {
        Done::Database(edited) => edited
            .broken
            .into_iter()
            .map(|b| format!("{}: {}", b.database, b.property))
            .collect::<Vec<_>>(),
        other => panic!("{other:?}"),
    };

    // Films' own Rating is read by nothing; People's is read through the relation
    let done = remove("People", "Rating");
    assert_eq!(broken(done), ["Films: Director rating", "Films: Score"]);
    assert_eq!(testing::read(&dir, "Films/database.yaml"), films);
    assert_eq!(
        testing::read(&dir, "People/database.yaml"),
        people.replace("  - name: Rating\n    type: number\n", "")
    );
    // A relation breaks what reads it and what reads the side it adds to the other database
    let done = remove("Films", "Director");
    assert_eq!(
        broken(done),
        ["Films: Director rating", "Films: Score", "People: Films"]
    );
}

// MARK: - A row's page

#[test]
fn a_rows_page_keeps_its_order_and_what_it_hides_only_while_they_say_something() {
    let order = |names: [&str; 3]| edit(json!({ "kind": "setPageOrder", "order": names }));
    let show = |visibility: &str| {
        edit(json!({ "kind": "setVisibility", "name": "Status", "visibility": visibility }))
    };
    let own = ["Status", "Finished on", "Rating"];

    let ordered = edited(order(["Rating", "Status", "Finished on"])).unwrap();
    let page = "page:\n  order:\n    - Rating\n    - Status\n    - Finished on\n\nviews:";
    assert_eq!(ordered, BOOKS.replace("views:", page));
    let hidden = edited_in(&ordered, show("hide_when_empty")).unwrap();
    let page = page.replace("\n\nviews", "\n  hide_when_empty:\n    - Status\n\nviews");
    assert_eq!(hidden, BOOKS.replace("views:", &page));
    let gone = edited_in(&hidden, show("hide")).unwrap();
    assert_eq!(gone, hidden.replace("hide_when_empty:", "hide:"));

    let shown = edited_in(&gone, show("show")).unwrap();
    assert_eq!(shown, ordered);
    // The properties' own order needs no key
    assert_eq!(edited_in(&shown, order(own)).unwrap(), BOOKS);
}

#[test]
fn a_duplicate_follows_its_property_on_a_rows_page_and_a_removed_one_leaves_it() {
    let text = BOOKS.replace(
        "views:",
        "page:\n  order: [Rating, Status]\n  hide: [Rating]\n\nviews:",
    );
    let copy = edit(json!({ "kind": "duplicateProperty", "name": "Rating", "copy": "Score" }));
    let copied = edited_in(&text, copy).unwrap();
    assert!(copied.contains("  order: [Rating, Score, Status]\n"));
    let remove = || edit(json!({ "kind": "removeProperty", "name": "Rating" }));
    let removed = edited_in(&text, remove()).unwrap();
    assert!(removed.contains("page:\n  order: [Status]\n\nviews:"));
    let only = BOOKS.replace("views:", "page:\n  hide: [Rating]\n\nviews:");
    assert!(!edited_in(&only, remove()).unwrap().contains("page:"));
}

// MARK: - Views

#[test]
fn a_view_edit_keeps_what_kioku_doesnt_know() {
    let text = "\
properties:
  - name: Status
    type: select
  - name: Mood
    type: scale # of a newer Kioku
    steps: 5
views:
  - name: Soon
    filter:
      - property: Mood
        rhymes_with: calm # a newer operator
      - any:
          - property: Status
            is: Done
          - property: Status
            sounds_like: Dun
      - property: Status
        is_not: Dropped
    sort:
      - { property: Status, direction: ascending, empty: last }
      - { by: chance }
    group_by: { property: Status, depth: 2 }
";
    let patch = edit(json!({
        "kind": "setView", "name": "Soon",
        "patch": {
            "filters": [{ "property": "Status", "op": "is", "value": "Reading" }],
            "groups": null,
            "sorts": [
                { "property": "title", "direction": "descending" },
                { "property": "Status", "direction": "ascending" }
            ],
            "groupBy": { "property": "Status", "hideEmpty": false }
        }
    }));

    let out = yaml::to_json(&edited_in(text, patch).unwrap()).unwrap();

    let view = &out["views"][0];
    assert_eq!(
        view["filter"],
        json!([
            { "property": "Status", "is": "Reading" },
            { "property": "Mood", "rhymes_with": "calm" },
            { "any": [
                { "property": "Status", "is": "Done" },
                { "property": "Status", "sounds_like": "Dun" }
            ] }
        ])
    );
    assert_eq!(
        view["sort"],
        json!([
            { "property": "title", "direction": "descending" },
            { "property": "Status", "direction": "ascending", "empty": "last" },
            { "by": "chance" }
        ])
    );
    assert_eq!(
        view["group_by"],
        json!({ "property": "Status", "hide_empty": false, "depth": 2 })
    );

    // A change of another setting of a property of a type Kioku doesn't know leaves its type
    let order = edit(json!({ "kind": "setPageOrder", "order": ["Mood"] }));
    let out = edited_in(text, order).unwrap();
    assert!(
        out.contains("    type: scale # of a newer Kioku\n    steps: 5\n"),
        "{out}"
    );
}

#[test]
fn a_view_takes_an_apps_layout_in_place_of_kiokus_and_back() {
    let set = |patch: serde_json::Value| {
        return edit(json!({ "kind": "setView", "name": "All books", "patch": patch }));
    };
    let app = edited(set(json!({ "otherType": "example.habits.year" }))).unwrap();
    let with_app = BOOKS.replace(
        "  - name: All books\n",
        "  - name: All books\n    type: example.habits.year\n",
    );
    assert_eq!(app, with_app);
    let read = crate::modules::database::definition::parse(&app);
    assert_eq!(
        read.views[0].other_type.as_deref(),
        Some("example.habits.year")
    );
    assert_eq!(read.views[0].kind, None);
    let board = edited_in(&app, set(json!({ "type": "board" }))).unwrap();
    assert!(
        board.contains("    type: board\n") && !board.contains("example.habits"),
        "{board}"
    );
    assert_eq!(
        edited_in(&app, set(json!({ "otherType": null }))).unwrap(),
        BOOKS
    );
    assert!(edited(set(json!({ "otherType": "year" }))).is_err());
}

#[test]
fn a_view_of_an_installed_apps_layout_says_nothing_of_a_table() {
    let (dir, root) = testing::workspace();
    let text = BOOKS.replace(
        "  - name: All books\n",
        "  - name: All books\n    type: example.habits.year\n",
    );
    testing::write_text(root.clone(), "Books/database.yaml".into(), text).unwrap();
    let says = |root: &str| {
        let read =
            crate::modules::database::commands::read_database(root.into(), "Books".into()).unwrap();
        return read
            .diagnostics
            .iter()
            .any(|d| d.message.contains("example.habits.year"));
    };
    assert!(says(&root));
    let app = dir.path().join(".kioku/apps/example.habits");
    std::fs::create_dir_all(&app).unwrap();
    std::fs::write(
        app.join("app.yaml"),
        "id: example.habits\nname: Habits\nversion: 0.1.0\ndescription: Habits.\napi: 1\nviews:\n  - name: year\n    label: Year\n    entry: year.html\n    database: days\ndatabases:\n  days:\n    label: Days\n    properties: [date]\npermissions:\n  - database: days\n    can: [read]\n    reason: Shows them.\n",
    )
    .unwrap();
    assert!(!says(&root));
}

#[test]
fn a_patch_writes_only_the_settings_it_changes_in_the_files_words() {
    let filters = edit(json!({
        "kind": "setView", "name": "Finished",
        "patch": {
            "filters": [
                { "property": "Status", "op": "is", "value": "Done" },
                { "property": "Finished on", "op": "on_or_after", "value": "2026-01-01" }
            ]
        }
    }));
    let out = edited(filters).unwrap();
    assert_eq!(
        out,
        BOOKS.replace(
            "        is: Done\n      - any:",
            "        is: Done\n      - property: Finished on\n        on_or_after: \"2026-01-01\"\n      - any:"
        )
    );
    // A grouping by a property alone stays short, hiding empty groups as a table does without a word, and an unchanged
    // setting sent along stays as written
    let group = edit(json!({
        "kind": "setView", "name": "Finished",
        "patch": {
            "groupBy": { "property": "Status", "hideEmpty": true },
            "sorts": [{ "property": "Rating", "direction": "descending" }]
        }
    }));
    assert_eq!(
        edited(group).unwrap(),
        BOOKS.replace("group_by: Rating", "group_by: Status")
    );
}

#[test]
fn a_sub_group_is_written_after_the_group_and_goes_with_its_property() {
    let sub = edit(json!({
        "kind": "setView", "name": "Finished",
        "patch": { "subGroupBy": { "property": "Status", "hideEmpty": false } }
    }));
    let out = edited(sub).unwrap();
    // A table hides empty groups without a word, so showing them is written
    assert_eq!(
        out,
        BOOKS.replace(
            "    group_by: Rating\n",
            "    group_by: Rating\n    sub_group_by:\n      property: Status\n      hide_empty: false\n"
        )
    );
    let mut view = crate::modules::database::definition::read_view(
        &kioku_format::yaml::to_json("name: Finished\nsub_group_by: Status\n").unwrap(),
        "",
    );
    assert_eq!(view.sub_group_by.take().unwrap().property, "Status");
}

#[test]
fn a_grouping_keeps_hiding_its_empty_groups_or_not_when_its_layout_changes() {
    // Finished, a table, hides its empty groups without a word; as a board, which shows them, it says so
    let board = edit(json!({
        "kind": "setView", "name": "Finished",
        "patch": { "type": "board" }
    }));
    let out = edited(board).unwrap();
    assert!(
        out.contains("    type: board\n")
            && out.contains("    group_by:\n      property: Rating\n      hide_empty: true\n"),
        "{out}"
    );
    // A grouping that doesn't say hides its empty groups as its layout does: a board's show, a table's hide
    let view = crate::modules::database::definition::read_view(
        &kioku_format::yaml::to_json("name: Board\ntype: board\ngroup_by: Status\n").unwrap(),
        "",
    );
    let group_by = view.group_by.unwrap();
    assert_eq!(group_by.hide_empty, None);
    assert!(!group_by.hides_empty(view.kind));
    assert!(group_by.hides_empty(None));
}

#[test]
fn a_tables_layout_options_write_wrap_all_as_true_and_the_lines_and_icons_only_when_off() {
    let (dir, root) = testing::workspace();
    testing::write_text(root, "Books/database.yaml".into(), BOOKS.into()).unwrap();
    let schemas = Schemas::load(dir.path()).unwrap();
    let set = |text: &str, patch: serde_json::Value| {
        let change = edit(json!({ "kind": "setView", "name": "All books", "patch": patch }));
        return in_file(text, "Books", &schemas, &change).unwrap();
    };
    let off = set(
        BOOKS,
        json!({ "wrap": true, "showVerticalLines": false, "showPageIcon": false }),
    );
    assert_eq!(
        off,
        BOOKS.replace(
            "    columns: [Status, Rating]\n",
            "    columns: [Status, Rating]\n    wrap: true\n    show_vertical_lines: false\n    show_page_icon: false\n"
        )
    );
    let view = &crate::modules::database::definition::parse(&off).views[0];
    assert_eq!(
        view.wrap,
        Some(crate::modules::database::definition::ViewWrap::All(true))
    );
    assert_eq!(
        (view.show_vertical_lines, view.show_page_icon),
        (Some(false), Some(false))
    );
    // Shown again, as without the keys, and one column wrapping, they go and the list is written
    let on = set(
        &off,
        json!({ "wrap": ["title"], "showVerticalLines": true, "showPageIcon": null }),
    );
    assert_eq!(
        on,
        BOOKS.replace(
            "    columns: [Status, Rating]\n",
            "    columns: [Status, Rating]\n    wrap:\n      - title\n"
        )
    );
}

#[test]
fn a_tables_frozen_columns_are_written_unless_name_alone_is_as_without_the_key() {
    let set = |count: serde_json::Value| {
        return edited(edit(json!({
            "kind": "setView", "name": "All books", "patch": { "frozenColumns": count }
        })))
        .unwrap();
    };
    assert!(set(json!(3)).contains("      Rating: 90\n    frozen_columns: 3\n"));
    assert!(set(json!(0)).contains("    frozen_columns: 0\n"));
    assert_eq!(set(json!(1)), BOOKS);
}

#[test]
fn null_and_defaults_take_a_setting_out() {
    let out = edited(edit(json!({
        "kind": "setView", "name": "Finished",
        "patch": { "groupBy": null, "sorts": [], "calculate": {}, "open": "side_peek", "name": "Done books" }
    })))
    .unwrap();
    let expected = BOOKS
        .replace("  - name: Finished\n", "  - name: Done books\n")
        .replace(
            "    sort:\n      - property: Rating\n        direction: descending\n",
            "",
        )
        .replace("    group_by: Rating\n", "")
        .replace("    calculate:\n      Rating: average\n", "");
    assert_eq!(out, expected);
}

#[test]
fn a_new_view_is_a_copy_or_starts_from_its_patch() {
    let copy = edit(json!({ "kind": "addView", "name": "All books copy", "like": "All books" }));
    assert_eq!(
        edited(copy).unwrap(),
        format!("{BOOKS}  - name: All books copy\n    columns:\n      - Status\n      - Rating\n    widths:\n      Rating: 90\n")
    );
    let board = edit(json!({
        "kind": "addView", "name": "Board",
        "patch": { "type": "board", "groupBy": { "property": "Status", "hideEmpty": false } }
    }));
    assert_eq!(
        edited(board).unwrap(),
        format!("{BOOKS}  - name: Board\n    type: board\n    group_by:\n      property: Status\n")
    );
    let taken = edit(json!({ "kind": "addView", "name": "Finished" }));
    assert!(edited(taken).is_err());
}

#[test]
fn a_view_goes_but_the_last_one_stays() {
    let out = edited(edit(json!({ "kind": "removeView", "name": "All books" }))).unwrap();
    assert_eq!(
        out,
        BOOKS.replace(
            "  - name: All books\n    columns: [Status, Rating]\n    widths:\n      Rating: 90\n",
            ""
        )
    );
    let (dir, root) = testing::workspace();
    let one = "views:\n  - name: All\n";
    testing::write_text(root, "Books/database.yaml".into(), one.into()).unwrap();
    let schemas = Schemas::load(dir.path()).unwrap();
    let remove = edit(json!({ "kind": "removeView", "name": "All" }));
    assert!(in_file(one, "Books", &schemas, &remove).is_err());
}

#[test]
fn a_database_without_views_keeps_all_when_one_is_added() {
    let (dir, root) = testing::workspace();
    let text = "properties:\n  - name: Due\n    type: date\n";
    testing::write_text(root, "Books/database.yaml".into(), text.into()).unwrap();
    let schemas = Schemas::load(dir.path()).unwrap();
    let add = edit(json!({ "kind": "addView", "name": "Board", "patch": { "type": "board" } }));
    assert_eq!(
        in_file(text, "Books", &schemas, &add).unwrap(),
        format!("{text}\nviews:\n  - name: All\n  - name: Board\n    type: board\n")
    );
}

// MARK: - The database's look and templates

#[test]
fn an_icon_and_a_cover_go_after_the_title_and_out_again() {
    let set = edited(edit(json!({ "kind": "setIcon", "icon": "📚" }))).unwrap();
    assert_eq!(
        set,
        BOOKS.replace("title: Reading list\n", "title: Reading list\nicon: 📚\n")
    );
    let cover = edited(edit(
        json!({ "kind": "setCover", "cover": "sunset", "position": 0.25 }),
    ))
    .unwrap();
    assert_eq!(
        cover,
        BOOKS.replace(
            "title: Reading list\n",
            "title: Reading list\ncover: sunset\ncover_position: 0.25\n"
        )
    );
    let (dir, root) = testing::workspace();
    testing::write_text(root, "Books/database.yaml".into(), set.clone()).unwrap();
    let schemas = Schemas::load(dir.path()).unwrap();
    let none = edit(json!({ "kind": "setIcon", "icon": null }));
    assert_eq!(in_file(&set, "Books", &schemas, &none).unwrap(), BOOKS);
}

#[test]
fn templates_get_a_section_that_goes_once_empty() {
    let repeat = edit(json!({
        "kind": "setRepeat", "template": "weekly",
        "repeat": { "template": "weekly", "every": "week", "weekdays": ["monday", "friday"] }
    }));
    let out = edited(repeat).unwrap();
    let section = "\ntemplates:\n  repeat:\n    - template: weekly\n      every: week\n      on: [monday, friday]\n";
    assert_eq!(out, format!("{BOOKS}{section}"));

    let (dir, root) = testing::workspace();
    testing::write_text(root, "Books/database.yaml".into(), out.clone()).unwrap();
    let schemas = Schemas::load(dir.path()).unwrap();
    let stop = edit(json!({ "kind": "setRepeat", "template": "weekly", "repeat": null }));
    assert_eq!(in_file(&out, "Books", &schemas, &stop).unwrap(), BOOKS);
    let default = edit(json!({ "kind": "setDefaultTemplate", "template": "daily" }));
    assert_eq!(
        in_file(&out, "Books", &schemas, &default).unwrap(),
        format!("{BOOKS}\ntemplates:\n  default: daily\n  repeat:\n    - template: weekly\n      every: week\n      on: [monday, friday]\n")
    );
}

// MARK: - As an op

#[test]
fn a_new_status_starts_every_row_without_a_value_at_its_first_option() {
    let (dir, root) = testing::workspace();
    let write = |path: &str, text: &str| {
        testing::write_text(root.clone(), path.into(), text.into()).unwrap();
    };
    write("Books/database.yaml", BOOKS);
    write("Books/dune.md", "---\ntitle: Dune\n---\nSand\n");
    write("Books/emma.md", "---\nStage: Done\n---\n");
    write("Books/_templates/novel.md", "---\ntitle: Novel\n---\n");
    let op = Op::EditDatabase {
        database: "Books".into(),
        edit: Box::new(edit(
            json!({ "kind": "addProperty", "name": "Stage", "type": "status" }),
        )),
    };
    let Done::Database(edited) = apply::apply_one(dir.path(), &Author::You, op).unwrap() else {
        panic!("not an edit");
    };
    let row = |path: &str| StartedRow {
        path: path.into(),
        value: "Not started".into(),
    };
    assert_eq!(edited.started, [row("Books/dune.md")]);
    let read = |path: &str| testing::read(&dir, path);
    assert_eq!(
        read("Books/dune.md"),
        "---\ntitle: Dune\nStage: Not started\n---\nSand\n"
    );
    assert_eq!(read("Books/emma.md"), "---\nStage: Done\n---\n");
    assert_eq!(
        read("Books/_templates/novel.md"),
        "---\ntitle: Novel\n---\n"
    );
    // A row made later starts there too, also from a template without one
    for (template, title) in [(None, "Ulysses"), (Some("novel"), "Middlemarch")] {
        let made = crate::modules::templates::commands::create_from_template(
            root.clone(),
            crate::modules::templates::FromTemplate {
                database: "Books".into(),
                template: template.map(str::to_string),
                empty: Some(template.is_none()),
                ..Default::default()
            },
            Some(title.into()),
        )
        .unwrap();
        assert!(
            read(&made.path).contains("\nStage: Not started\n"),
            "{title}"
        );
    }
}

#[test]
fn an_edit_answers_the_text_before_and_after_and_keeps_an_outside_change_credited() {
    let (dir, root) = testing::workspace();
    testing::write_text(root.clone(), "Books/database.yaml".into(), BOOKS.into()).unwrap();
    let op = || Op::EditDatabase {
        database: "Books".into(),
        edit: Box::new(DatabaseEdit::SetIcon {
            icon: Some("📚".into()),
        }),
    };
    let Done::Database(edited) = apply::apply_one(dir.path(), &Author::You, op()).unwrap() else {
        panic!("not an edit");
    };
    assert_eq!(edited.before, BOOKS);
    assert_eq!(edited.after, testing::read(&dir, "Books/database.yaml"));
    assert!(edited.broken.is_empty());

    // Another app renames the database while the window sets its icon: the edit is made on the file as it is, so both
    // stay, and the other app's change is credited to Outside Kioku
    let renamed = edited
        .after
        .replace("title: Reading list", "title: Library");
    assert_ne!(renamed, edited.after);
    std::fs::write(dir.path().join("Books/database.yaml"), &renamed).unwrap();
    let clear = Op::EditDatabase {
        database: "Books".into(),
        edit: Box::new(DatabaseEdit::SetIcon { icon: None }),
    };
    apply::apply_one(dir.path(), &Author::You, clear).unwrap();
    let now = testing::read(&dir, "Books/database.yaml");
    assert!(now.contains("title: Library"), "{now}");
    assert!(!now.contains("📚"), "{now}");
    assert_eq!(
        testing::credits_of(&root, "Books/database.yaml"),
        testing::outside_only()
    );
}
