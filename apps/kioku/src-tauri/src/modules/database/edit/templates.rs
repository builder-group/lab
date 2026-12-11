//! Which template New starts from and which repeat: `templates:` of a `database.yaml`

use super::{kept_order, put_section, section, set_key, string, word};
use crate::modules::database::definition::{Period, Repeat};
use kioku_format::database::TEMPLATE_KEYS;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

const KEY: &str = "templates";

/// Sets the template New starts from
pub fn set_default_template(doc: &mut Hash, template: Option<&str>) {
    let mut section = section(doc, KEY);
    set_key(&mut section, "default", template.map(string), TEMPLATE_KEYS);
    put_section(doc, KEY, section);
}

/// Sets when `template` makes its page by itself, `None` for never
pub fn set_repeat(doc: &mut Hash, template: &str, repeat: Option<&Repeat>) {
    let mut section = section(doc, KEY);
    let mut list = match section.get(&string("repeat")) {
        Some(Yaml::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    let at = list.iter().position(|item| {
        return matches!(item, Yaml::Hash(h) if h.get(&string("template")).and_then(Yaml::as_str) == Some(template));
    });
    match (at, repeat) {
        (Some(at), None) => {
            list.remove(at);
        }
        (Some(at), Some(repeat)) => {
            list[at] = kept_order(Some(&list[at]), repeat_yaml(template, repeat))
        }
        (None, Some(repeat)) => list.push(repeat_yaml(template, repeat)),
        (None, None) => {}
    }
    let list = (!list.is_empty()).then_some(Yaml::Array(list));
    set_key(&mut section, "repeat", list, TEMPLATE_KEYS);
    put_section(doc, KEY, section);
}

fn repeat_yaml(template: &str, repeat: &Repeat) -> Yaml {
    let mut out = Hash::new();
    out.insert(string("template"), string(template));
    out.insert(string("every"), word(repeat.every));
    if repeat.every == Period::Week {
        let days = repeat
            .weekdays
            .clone()
            .unwrap_or_default()
            .into_iter()
            .map(word)
            .collect::<Vec<_>>();
        let days = if days.is_empty() {
            vec![string("monday")]
        } else {
            days
        };
        out.insert(string("on"), Yaml::Array(days));
    }
    if let Some(day) = repeat
        .day
        .filter(|d| repeat.every == Period::Month && *d != 1)
    {
        out.insert(string("on"), Yaml::Integer(i64::from(day)));
    }
    if let Some(at) = &repeat.at {
        out.insert(string("at"), string(at));
    }
    return Yaml::Hash(out);
}
