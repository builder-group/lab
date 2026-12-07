//! An option's new name in its database's `database.yaml`, for `Op::RenameOption`: the option in its property's
//! `options:`, where its `color:` and a status's `group:` stay with it, and in the database's views each filter
//! value of that property naming it and each `group_by` or `sub_group` `hidden:` group it is. A removed option
//! leaves `options:`, and views stay as they are, as a filter on a value no row has any more matches nothing.
//!
//! Like a property's rename (`property_rename`), a file changes only the lines of what it changes and must read as
//! the file with only that change, or the rename is refused rather than written wrong.

use super::filter_input::compares_values;
use super::scalars::{self, Scalar, Seg};
use kioku_format::yaml;
use serde_json::Value;

/// The new text of a `database.yaml`, `text`, with the option `from` of `property` named `to`, or removed where
/// `to` is `None`; `None` where the file names it nowhere. Fails when the file doesn't read as YAML, or the option
/// can't be changed in its lines.
pub fn in_file(
    text: &str,
    property: &str,
    from: &str,
    to: Option<&str>,
) -> Result<Option<String>, String> {
    let doc = yaml::to_json(text).map_err(|e| e.to_string())?;
    let refused = || {
        format!("{from} can't be changed in database.yaml line by line. Change it there by hand.")
    };
    let Some(to) = to else {
        return remove(text, &doc, property, from).map_err(|_| refused());
    };
    let edits: Vec<(Scalar, String)> = scalars::scalars(text)?
        .into_iter()
        .filter(|scalar| !scalar.is_key && scalar.value == from)
        .filter(|scalar| names_option(&doc, &scalar.path, property))
        .map(|scalar| (scalar, to.to_string()))
        .collect();
    if edits.is_empty() {
        return Ok(None);
    }
    return scalars::rewrite(text, &doc, &edits)?
        .map(Some)
        .ok_or_else(refused);
}

/// Whether a scalar at `path` is an option of `property`: an item of its `options:`, or such an item's `name:`, a
/// filter's value on it, or a group a view that groups by it hides
fn names_option(doc: &Value, path: &[Seg], property: &str) -> bool {
    return match path {
        [Seg::Key(top), Seg::Index(i), Seg::Key(options), Seg::Index(_), rest @ ..]
            if top == "properties" && options == "options" =>
        {
            let is_option = matches!(rest, [] | [Seg::Key(_)])
                && rest
                    .first()
                    .is_none_or(|key| *key == Seg::Key("name".into()));
            is_option && doc["properties"][*i]["name"] == property
        }
        [Seg::Key(top), Seg::Index(v), view @ ..] if top == "views" => {
            names_view_option(&doc["views"][*v], view, property)
        }
        _ => false,
    };
}

/// Whether a scalar of `view`, at `path` from it, names an option of `property`: a filter's value on it, or a group
/// its grouping by it hides. A page's view block names options so too (`view_blocks`).
pub fn names_view_option(view: &Value, path: &[Seg], property: &str) -> bool {
    return match path {
        [Seg::Key(group), Seg::Key(hidden), Seg::Index(_)]
            if (group == "group_by" || group == "sub_group") && hidden == "hidden" =>
        {
            view[group.as_str()]["property"] == property
        }
        [Seg::Key(filter), ..] if filter == "filter" => is_filter_value(view, path, property),
        _ => false,
    };
}

/// Whether the scalar at `path` from `doc`, in a view's `filter:`, is the value of a condition on `property`, or an
/// item of its list of values
fn is_filter_value(doc: &Value, path: &[Seg], property: &str) -> bool {
    let condition = match path {
        [parent @ .., Seg::Key(op)] if compares_values(op) => parent,
        [parent @ .., Seg::Key(op), Seg::Index(_)] if compares_values(op) => parent,
        _ => return false,
    };
    return at(doc, condition).is_some_and(|node| node["property"] == property);
}

fn at<'a>(doc: &'a Value, path: &[Seg]) -> Option<&'a Value> {
    let mut node = doc;
    for seg in path {
        node = match seg {
            Seg::Key(key) => node.get(key)?,
            Seg::Index(i) => node.get(i)?,
        };
    }
    return Some(node);
}

// MARK: - Removing an option

/// `text` without the option `from` in `options:` of `property`, `None` where it doesn't list it. Its lines go in a
/// block list, the item and its comma in a flow list.
fn remove(text: &str, doc: &Value, property: &str, from: &str) -> Result<Option<String>, ()> {
    let Some(properties) = doc["properties"].as_array() else {
        return Ok(None);
    };
    let Some(i) = properties.iter().position(|p| p["name"] == property) else {
        return Ok(None);
    };
    let Some(options) = properties[i]["options"].as_array() else {
        return Ok(None);
    };
    let is_it = |option: &Value| option == from || option["name"] == from;
    let Some(j) = options.iter().position(is_it) else {
        return Ok(None);
    };
    let found = scalars::scalars(text).map_err(|_| ())?;
    let options_path = [
        Seg::Key("properties".into()),
        Seg::Index(i),
        Seg::Key("options".into()),
    ];
    let key = found
        .iter()
        .find(|s| s.is_key && s.path == options_path)
        .ok_or(())?;
    let (key_span, _) = scalars::replacement(text, key, &key.value).map_err(|_| ())?;
    let colon = key_span.end + text[key_span.end..].find(':').ok_or(())?;
    let after = colon + 1;
    let value_at =
        after + (text[after..].len() - text[after..].trim_start_matches([' ', '\t']).len());
    let out = if text[value_at..].starts_with('[') {
        without_flow_item(text, value_at, j).ok_or(())?
    } else {
        let mut item_path = options_path.to_vec();
        item_path.push(Seg::Index(j));
        let first = found
            .iter()
            .filter(|s| s.path.starts_with(&item_path))
            .map(|s| s.start)
            .min()
            .ok_or(())?;
        let mut out = without_block_item(text, first).ok_or(())?;
        // The last item gone, the list is written empty, as `[]`
        if options.len() == 1 {
            out.insert_str(after, " []");
        }
        out
    };
    let mut expected = doc.clone();
    if let Some(options) = expected["properties"][i]["options"].as_array_mut() {
        options.remove(j);
    }
    let read = yaml::to_json(&out).map_err(|_| ())?;
    return if read == expected {
        Ok(Some(out))
    } else {
        Err(())
    };
}

/// `text` without the block list item whose text starts at `first`: its `- ` line and the lines under it
fn without_block_item(text: &str, first: usize) -> Option<String> {
    let line_start = text[..first].rfind('\n').map_or(0, |at| at + 1);
    let prefix = &text[line_start..first];
    let dash = prefix.find('-')?;
    if !prefix[..dash].chars().all(|c| c == ' ') {
        return None;
    }
    let mut end = text[first..]
        .find('\n')
        .map_or(text.len(), |at| first + at + 1);
    let mut at = end;
    while at < text.len() {
        let line_end = text[at..].find('\n').map_or(text.len(), |n| at + n + 1);
        let line = &text[at..line_end];
        let content = line.trim_end_matches(['\n', '\r']);
        if !content.trim().is_empty() {
            let indent = content.len() - content.trim_start_matches(' ').len();
            if indent <= dash {
                break;
            }
            end = line_end;
        }
        at = line_end;
    }
    let mut out = text.to_string();
    out.replace_range(line_start..end, "");
    return Some(out);
}

/// `text` without the `index`th item of the flow list that opens at `open`, with the comma between it and its
/// neighbor
fn without_flow_item(text: &str, open: usize, index: usize) -> Option<String> {
    let items = flow_items(text, open)?;
    let item = items.get(index)?.clone();
    let span = if let Some(next) = items.get(index + 1) {
        item.start..next.start
    } else if index > 0 {
        items[index - 1].end..item.end
    } else {
        item
    };
    let mut out = text.to_string();
    out.replace_range(span, "");
    return Some(out);
}

/// The spans of a flow list's items, from the `[` at `open`, each without the spaces around it
fn flow_items(text: &str, open: usize) -> Option<Vec<std::ops::Range<usize>>> {
    let mut items = Vec::new();
    let mut depth = 0;
    let mut quote: Option<char> = None;
    let mut start = open + 1;
    // A quote opens a quoted scalar only where a scalar starts, so `it's` stays a plain one
    let mut last = '[';
    let mut chars = text[open..]
        .char_indices()
        .map(|(at, c)| (open + at, c))
        .peekable();
    while let Some((at, c)) = chars.next() {
        if let Some(q) = quote {
            if q == '"' && c == '\\' {
                chars.next();
            } else if c == q {
                // `''` is a quote inside single quotes
                if q == '\'' && chars.peek().is_some_and(|(_, next)| *next == '\'') {
                    chars.next();
                } else {
                    quote = None;
                }
            }
            continue;
        }
        let is_start = matches!(last, '[' | '{' | ',' | ':');
        if !c.is_whitespace() {
            last = c;
        }
        match c {
            '\'' | '"' if is_start => quote = Some(c),
            '[' | '{' => depth += 1,
            ']' | '}' => {
                depth -= 1;
                if depth == 0 {
                    push_item(text, start..at, &mut items);
                    return Some(items);
                }
            }
            ',' if depth == 1 => {
                push_item(text, start..at, &mut items);
                start = at + 1;
            }
            _ => {}
        }
    }
    return None;
}

fn push_item(text: &str, span: std::ops::Range<usize>, items: &mut Vec<std::ops::Range<usize>>) {
    let part = &text[span.clone()];
    let trimmed = part.trim();
    if trimmed.is_empty() {
        return;
    }
    let start = span.start + (part.len() - part.trim_start().len());
    items.push(start..start + trimmed.len());
}

#[cfg(test)]
mod tests {
    use super::*;

    const TASKS: &str = r#"$kioku: database@1
properties:
  - name: Status
    type: status
    options:
      - { name: Todo, group: todo }
      - name: Doing # started
        group: doing
        color: blue
      - { name: Done, group: done }
  - name: Tags
    type: multi_select
    options: [Home, 'Doing', { name: Work, color: red }]
views:
  - name: Board
    type: board
    filter:
      - property: Status
        is_not: Doing
      - any:
          - property: Status
            is: [Todo, Doing]
          - property: Tags
            contains: Doing
          - property: Status
            in_group: doing
    group_by:
      property: Status
      hidden: [Doing, null]
  - name: By tag
    group_by:
      property: Tags
      hidden: [Doing]
"#;

    #[test]
    fn a_rename_changes_the_option_and_what_the_views_name_it_in() {
        let next = in_file(TASKS, "Status", "Doing", Some("In progress")).unwrap();
        let expected = TASKS
            .replace(
                "      - name: Doing # started",
                "      - name: In progress # started",
            )
            .replace("        is_not: Doing", "        is_not: In progress")
            .replace(
                "            is: [Todo, Doing]",
                "            is: [Todo, In progress]",
            )
            .replace(
                "      hidden: [Doing, null]",
                "      hidden: [In progress, null]",
            );
        // Tags' option of the same name, and the views that filter or group by Tags, stay
        assert!(expected.contains("options: [Home, 'Doing',"));
        assert!(expected.contains("contains: Doing\n"));
        assert!(expected.contains("      hidden: [Doing]\n"));
        assert_eq!(next.as_deref(), Some(expected.as_str()));
    }

    #[test]
    fn a_rename_changes_only_the_values_of_operators_that_compare_options() {
        let text = "properties:\n  - name: Status\n    type: status\n    options:\n      - name: done\n        group: done\nviews:\n  - name: Open\n    type: table\n    filter:\n      - property: Status\n        in_group: done\n      - property: Status\n        is_not: done\n      - property: Status\n        note: done\n";
        let next = in_file(text, "Status", "done", Some("Shipped"))
            .unwrap()
            .unwrap();
        assert_eq!(
            next,
            text.replace("      - name: done\n", "      - name: Shipped\n")
                .replace("is_not: done", "is_not: Shipped")
        );
    }

    #[test]
    fn a_rename_keeps_an_options_quotes_and_color() {
        let next = in_file(TASKS, "Tags", "Doing", Some("Busy: now"))
            .unwrap()
            .unwrap();
        assert!(
            next.contains("options: [Home, 'Busy: now', { name: Work, color: red }]"),
            "{next}"
        );
        assert!(
            next.contains("            contains: \"Busy: now\"\n"),
            "{next}"
        );
        assert!(next.contains("      hidden: [\"Busy: now\"]\n"), "{next}");
        let next = in_file(TASKS, "Tags", "Work", Some("Job"))
            .unwrap()
            .unwrap();
        assert!(next.contains("{ name: Job, color: red }"), "{next}");
        assert_eq!(
            in_file(TASKS, "Tags", "Garden", Some("Yard")).unwrap(),
            None
        );
    }

    #[test]
    fn a_removed_option_leaves_its_list_in_either_form() {
        let next = in_file(TASKS, "Status", "Doing", None).unwrap().unwrap();
        let expected = TASKS.replace(
            "      - name: Doing # started\n        group: doing\n        color: blue\n",
            "",
        );
        assert_eq!(next, expected);
        let next = in_file(TASKS, "Tags", "Work", None).unwrap().unwrap();
        assert!(next.contains("    options: [Home, 'Doing']\n"), "{next}");
        let next = in_file(TASKS, "Tags", "Home", None).unwrap().unwrap();
        assert!(
            next.contains("    options: ['Doing', { name: Work, color: red }]\n"),
            "{next}"
        );

        let one = "properties:\n  - name: Mood\n    type: select\n    options:\n      - Good\nviews: []\n";
        assert_eq!(
            in_file(one, "Mood", "Good", None).unwrap().as_deref(),
            Some("properties:\n  - name: Mood\n    type: select\n    options: []\nviews: []\n")
        );
    }
}
