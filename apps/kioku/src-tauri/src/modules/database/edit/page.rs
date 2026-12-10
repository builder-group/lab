//! How a row's page shows its properties: `page:` of a `database.yaml`, its order and what it hides

use super::{from_json, list_mut, set_key, string, TOP_ORDER};
use crate::modules::database::definition::PropertyVisibility;
use kioku_format::database::PAGE_KEYS;
use serde_json::json;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// Sets the order a row's page lists its properties in, or takes it out where `order` is `unordered`, the one they
/// have without it
pub fn set_order(doc: &mut Hash, unordered: &[&str], order: &[String]) {
    let mut section = section(doc);
    let is_unordered = order
        .iter()
        .map(String::as_str)
        .eq(unordered.iter().copied());
    let value = (!is_unordered).then(|| from_json(&json!(order)));
    set_key(&mut section, "order", value, PAGE_KEYS);
    put_section(doc, section);
}

/// Sets when a row's page shows the property `name`
pub fn set_visibility(doc: &mut Hash, name: &str, visibility: PropertyVisibility) {
    let mut section = section(doc);
    for key in ["hide_when_empty", "hide"] {
        forget_in(&mut section, key, name);
    }
    let key = match visibility {
        PropertyVisibility::Show => None,
        PropertyVisibility::HideWhenEmpty => Some("hide_when_empty"),
        PropertyVisibility::Hide => Some("hide"),
    };
    if let Some(key) = key {
        list_mut(&mut section, key, PAGE_KEYS).push(string(name));
    }
    put_section(doc, section);
}

/// Takes the property `name` out of `page:`
pub fn forget_property(doc: &mut Hash, name: &str) {
    let mut section = section(doc);
    if section.is_empty() {
        return;
    }
    for key in PAGE_KEYS {
        forget_in(&mut section, key, name);
    }
    put_section(doc, section);
}

/// Lists the property `copy` right after `name`, where the order lists that
pub fn list_after(doc: &mut Hash, name: &str, copy: &str) {
    let Some(Yaml::Hash(section)) = doc.get_mut(&string("page")) else {
        return;
    };
    if let Some(Yaml::Array(order)) = section.get_mut(&string("order")) {
        if let Some(at) = order.iter().position(|item| item.as_str() == Some(name)) {
            order.insert(at + 1, string(copy));
        }
    }
}

/// Takes `name` out of the list `key`, and the list out once it is empty
fn forget_in(section: &mut Hash, key: &str, name: &str) {
    let Some(Yaml::Array(items)) = section.get_mut(&string(key)) else {
        return;
    };
    let count = items.len();
    items.retain(|item| item.as_str() != Some(name));
    if items.is_empty() && count > 0 {
        section.remove(&string(key));
    }
}

/// `page:`, empty when missing
fn section(doc: &Hash) -> Hash {
    return match doc.get(&string("page")) {
        Some(Yaml::Hash(section)) => section.clone(),
        _ => Hash::new(),
    };
}

/// Puts `page:` back, or takes it out once empty, rather than leaving `{}`
fn put_section(doc: &mut Hash, section: Hash) {
    let value = (!section.is_empty()).then_some(Yaml::Hash(section));
    set_key(doc, "page", value, TOP_ORDER);
}
