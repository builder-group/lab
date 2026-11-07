//! Facts: a value with its unit and source, or unknown. Unknown is never a default number: there is no `Default` with
//! a value, no `unwrap_or` and no deref to the number. A reader gets a `Reading` it has to match on.

use crate::ids::SourceId;
use crate::units::Quantity;
use serde::ser::SerializeStruct;
use serde::{Deserialize, Serialize, Serializer};
use specta::Type;
use std::collections::BTreeMap;

/// Who said a value or closed a check. The person owns the result, so what an agent did stays marked as its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Actor {
    Person,
    Agent,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KnownFact<T> {
    pub value: T,
    pub unit: Option<String>,
    pub source: Option<SourceId>,
    /// Who stated it in this project. With none, it came with its part.
    #[serde(default)]
    pub by: Option<Actor>,
}

/// By hand, as `skip_serializing_if` can't be exported to TypeScript. A fact nobody stated reads as its pack wrote it.
impl<T: Serialize> Serialize for KnownFact<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut fact = serializer.serialize_struct("KnownFact", 4)?;
        fact.serialize_field("value", &self.value)?;
        fact.serialize_field("unit", &self.unit)?;
        fact.serialize_field("source", &self.source)?;
        if let Some(by) = &self.by {
            fact.serialize_field("by", by)?;
        }
        return fact.end();
    }
}

/// `{ value, unit, source }` when known, `null` when unknown. A missing key reads as unknown as well.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct Fact<T>(Option<KnownFact<T>>);

impl<T> Fact<T> {
    pub fn unknown() -> Self {
        return Self(None);
    }

    pub fn known(value: T, unit: Option<&str>, source: Option<SourceId>) -> Self {
        return Self(Some(KnownFact {
            value,
            unit: unit.map(str::to_string),
            source,
            by: None,
        }));
    }

    pub fn is_known(&self) -> bool {
        return self.0.is_some();
    }

    pub fn details(&self) -> Option<&KnownFact<T>> {
        return self.0.as_ref();
    }
}

impl<Q: Quantity> Fact<Q> {
    pub fn of(value: Q, source: Option<SourceId>) -> Self {
        return Self::known(value, Some(Q::UNIT), source);
    }

    pub fn reading(&self) -> Reading<Q> {
        return match &self.0 {
            Some(known) => Reading::Known(known.value),
            None => Reading::Unknown,
        };
    }
}

/// What a fact in an open `facts` map holds. Lists and records carry values such as pressure and temperature rating
/// pairs; see `docs/packs.md`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(untagged)]
pub enum FactValue {
    Number(#[specta(type = specta_typescript::Number)] f64),
    Text(String),
    Flag(bool),
    List(Vec<FactValue>),
    Record(BTreeMap<String, FactValue>),
}

/// An open set of named facts. The analysis modules give names their meaning; the project file doesn't.
pub type Facts = BTreeMap<String, Fact<FactValue>>;

/// The result of reading a fact as a number with a unit
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Reading<Q> {
    Known(Q),
    Unknown,
    /// The fact is known but isn't a number in this unit. Treated like unknown by checks: it never becomes a number.
    WrongUnit,
}

impl Fact<FactValue> {
    pub fn read<Q: Quantity>(&self) -> Reading<Q> {
        let Some(known) = &self.0 else {
            return Reading::Unknown;
        };
        return match (&known.value, known.unit.as_deref()) {
            (FactValue::Number(value), Some(unit)) if unit == Q::UNIT => Reading::Known(Q::new(*value)),
            _ => Reading::WrongUnit,
        };
    }
}

/// Reads a named fact from an open set. A missing name reads as unknown.
pub fn read_fact<Q: Quantity>(facts: &Facts, name: &str) -> Reading<Q> {
    return match facts.get(name) {
        Some(fact) => fact.read::<Q>(),
        None => Reading::Unknown,
    };
}

/// The value of a named fact in this unit, or nothing when it's unknown or in another unit
pub fn known<Q: Quantity>(facts: &Facts, name: &str) -> Option<f64> {
    return match read_fact::<Q>(facts, name) {
        Reading::Known(value) => Some(value.get()),
        _ => None,
    };
}

/// The raw value of a named fact
pub fn value_of<'a>(facts: &'a Facts, name: &str) -> Option<&'a FactValue> {
    return facts.get(name).and_then(Fact::details).map(|known| &known.value);
}

pub fn text_of<'a>(facts: &'a Facts, name: &str) -> Option<&'a str> {
    return match value_of(facts, name) {
        Some(FactValue::Text(text)) => Some(text),
        _ => None,
    };
}

pub fn flag_of(facts: &Facts, name: &str) -> Option<bool> {
    return match value_of(facts, name) {
        Some(FactValue::Flag(flag)) => Some(*flag),
        _ => None,
    };
}

/// A plain count or ratio, a number with no unit
pub fn number_of(facts: &Facts, name: &str) -> Option<f64> {
    let details = facts.get(name).and_then(Fact::details)?;
    return match (&details.value, details.unit.as_deref()) {
        (FactValue::Number(value), None) => Some(*value),
        _ => None,
    };
}

impl FactValue {
    pub fn as_number(&self) -> Option<f64> {
        return match self {
            FactValue::Number(value) => Some(*value),
            _ => None,
        };
    }

    pub fn as_text(&self) -> Option<&str> {
        return match self {
            FactValue::Text(text) => Some(text),
            _ => None,
        };
    }

    pub fn as_list(&self) -> Option<&[FactValue]> {
        return match self {
            FactValue::List(items) => Some(items),
            _ => None,
        };
    }

    pub fn field(&self, name: &str) -> Option<&FactValue> {
        return match self {
            FactValue::Record(fields) => fields.get(name),
            _ => None,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::units::{Amps, Millimetres, Volts};

    #[test]
    fn unknown_fact_round_trips_as_null() {
        let fact: Fact<Millimetres> = serde_json::from_str("null").unwrap();
        assert!(!fact.is_known());
        assert_eq!(fact.reading(), Reading::Unknown);
        assert_eq!(serde_json::to_string(&fact).unwrap(), "null");
    }

    #[test]
    fn known_fact_keeps_value_unit_and_source() {
        let fact: Fact<Millimetres> = serde_json::from_str(r#"{ "value": 12.5, "unit": "mm", "source": "sheet" }"#).unwrap();
        assert_eq!(fact.reading(), Reading::Known(Millimetres(12.5)));
        assert_eq!(fact.details().unwrap().source.as_ref().unwrap().0, "sheet");
    }

    #[test]
    fn missing_key_reads_as_unknown() {
        #[derive(Deserialize)]
        struct Holder {
            width: Fact<Millimetres>,
        }
        let holder: Holder = serde_json::from_str("{}").unwrap();
        assert!(!holder.width.is_known());
    }

    #[test]
    fn reading_in_another_unit_never_becomes_a_number() {
        let facts: Facts = serde_json::from_str(r#"{ "rating": { "value": 40, "unit": "A", "source": null }, "name": { "value": "x", "unit": null, "source": null } }"#).unwrap();
        assert_eq!(read_fact::<Amps>(&facts, "rating"), Reading::Known(Amps(40.0)));
        assert_eq!(read_fact::<Volts>(&facts, "rating"), Reading::WrongUnit);
        assert_eq!(read_fact::<Amps>(&facts, "name"), Reading::WrongUnit);
        assert_eq!(read_fact::<Amps>(&facts, "absent"), Reading::Unknown);
    }

    #[test]
    fn fact_values_hold_rating_pairs() {
        let facts: Facts = serde_json::from_str(
            r#"{ "ratings": { "value": [{ "pressureBar": 10, "temperatureC": 20 }, { "pressureBar": 3, "temperatureC": 60 }], "unit": null, "source": null } }"#,
        )
        .unwrap();
        let known = facts["ratings"].details().unwrap();
        let FactValue::List(pairs) = &known.value else {
            panic!("expected a list");
        };
        assert_eq!(pairs.len(), 2);
    }
}
