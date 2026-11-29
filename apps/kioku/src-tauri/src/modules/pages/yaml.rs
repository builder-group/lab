//! YAML as JSON values, for a page's frontmatter, a `database.yaml` and the settings of a ```` ```kioku-view ````
//! block alike.

use serde_json::{Number, Value};
use yaml_rust2::Yaml;

/// A YAML mapping's key as a property name
pub fn key_text(key: Yaml) -> Option<String> {
    return match key {
        Yaml::String(s) | Yaml::Real(s) => Some(s),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    };
}

/// A YAML value as JSON. A real number JSON can't hold, such as `.nan`, stays text, and a key that isn't text, a
/// number or a bool is left out.
pub fn to_json(value: Yaml) -> Value {
    return match value {
        Yaml::String(s) => Value::String(s),
        Yaml::Integer(i) => Value::Number(i.into()),
        Yaml::Real(s) => s
            .parse::<f64>()
            .ok()
            .and_then(Number::from_f64)
            .map(Value::Number)
            .unwrap_or(Value::String(s)),
        Yaml::Boolean(b) => Value::Bool(b),
        Yaml::Array(items) => Value::Array(items.into_iter().map(to_json).collect()),
        Yaml::Hash(hash) => Value::Object(
            hash.into_iter()
                .filter_map(|(k, v)| return Some((key_text(k)?, to_json(v))))
                .collect(),
        ),
        Yaml::Null | Yaml::Alias(_) | Yaml::BadValue => Value::Null,
    };
}
