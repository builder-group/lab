//! What the core doesn't ask of a part but a submitted one must have: every unknown said out loud, and every fact traced
//! to a source. This reads the raw JSON, since a missing key and a `null` are the same once parsed.

use super::PartIssue;
use serde_json::Value;
use yadori_core::analysis::modules::behaviour_spec;

const REQUIRED_KEYS: [(&str, &str); 11] = [
    ("id", "a short name such as `victron-smartshunt-500a`"),
    ("name", "what a person calls the product"),
    ("brand", "the brand, or null"),
    ("model", "the model, or null"),
    ("category", "a category, or null"),
    ("unit", "`piece`, `m`, `m2` or `kg`"),
    ("body", "`{ width, height, depth }`, or null when the part has no body"),
    ("image", "a link to a photo, or null"),
    ("referenceImage", "a link to the photo the drawing was made from, or null"),
    ("material", "`{ kind, rollLengths, facts }`, or null when you don't draw with it"),
    ("price", "`{ amount, currency, date, link }`, or null when unknown"),
];

/// Problems that stop a part, and what's left unknown, for the reply
#[derive(Debug, Default)]
pub struct PartReview {
    pub issues: Vec<PartIssue>,
    pub warnings: Vec<PartIssue>,
    pub unknowns: Vec<String>,
}

pub fn review_part(part: &Value) -> PartReview {
    let mut review = PartReview::default();
    let Some(record) = part.as_object() else {
        review.issues.push(PartIssue::new("part-not-a-record", "part", "a part must be a JSON record"));
        return review;
    };

    for (key, meaning) in REQUIRED_KEYS {
        if !record.contains_key(key) {
            review.issues.push(unknown_not_explicit(&format!("part.{key}"), meaning));
        }
    }
    if !record.contains_key("sources") {
        review.issues.push(PartIssue::new("unknown-not-explicit", "part.sources", "`sources` is missing").fix("Add `sources`, keyed by an ID each fact's `source` names: { title, link, date, access }."));
    }

    review_sources(record.get("sources"), &mut review);
    review_body(record.get("body"), &mut review);
    review_price(record.get("price"), &mut review);
    for (key, value) in [("brand", record.get("brand")), ("model", record.get("model")), ("price", record.get("price"))] {
        if value.is_some_and(Value::is_null) {
            review.unknowns.push(format!("part.{key}"));
        }
    }

    if let Some(ports) = record.get("ports").and_then(Value::as_array) {
        for (index, port) in ports.iter().enumerate() {
            review_facts(port.get("facts"), &format!("part.ports.{index}.facts"), &mut review);
        }
    }
    if let Some(behaviours) = record.get("behaviours").and_then(Value::as_array) {
        for (index, behaviour) in behaviours.iter().enumerate() {
            let path = format!("part.behaviours.{index}.facts");
            review_facts(behaviour.get("facts"), &path, &mut review);
            let Some(behaviour_type) = behaviour.get("type").and_then(Value::as_str) else {
                continue;
            };
            let Some(spec) = behaviour_spec(behaviour_type) else {
                review.warnings.push(PartIssue::new("behaviour-not-analysed", format!("part.behaviours.{index}.type"), format!("no analysis module reads `{behaviour_type}`, so its checks answer not verified")));
                continue;
            };
            for fact in spec.facts {
                let is_said = behaviour.get("facts").and_then(|facts| facts.get(fact.name)).is_some();
                if !is_said {
                    review.issues.push(unknown_not_explicit(&format!("{path}.{}", fact.name), &format!("a number in `{}` that the `{behaviour_type}` checks read, or null when unknown", fact.unit)));
                }
            }
        }
    }
    if let Some(material) = record.get("material").filter(|material| !material.is_null()) {
        review_facts(material.get("facts"), "part.material.facts", &mut review);
    }
    return review;
}

fn unknown_not_explicit(path: &str, meaning: &str) -> PartIssue {
    return PartIssue::new("unknown-not-explicit", path, format!("`{path}` is missing")).fix(format!("Give {meaning}. Write null for what you couldn't confirm: unknown has to be said, never left out."));
}

fn review_sources(sources: Option<&Value>, review: &mut PartReview) {
    let Some(sources) = sources.and_then(Value::as_object) else {
        return;
    };
    for (id, source) in sources {
        let access = source.get("access").and_then(Value::as_str);
        let has_link = source.get("link").is_some_and(|link| !link.is_null());
        if !has_link && access != Some("private") {
            review.issues.push(PartIssue::new("source-not-traceable", format!("part.sources.{id}.link"), format!("source `{id}` has no link")).fix("Link the page or datasheet, or set `access` to `private` for something only the person has, such as their own measurement."));
        }
        if source.get("date").is_none_or(Value::is_null) {
            review.warnings.push(PartIssue::new("source-not-dated", format!("part.sources.{id}.date"), format!("source `{id}` has no date")).fix("Give the date you read it, as YYYY-MM-DD."));
        }
    }
}

fn review_body(body: Option<&Value>, review: &mut PartReview) {
    let Some(body) = body else {
        return;
    };
    if body.is_null() {
        review.unknowns.push("part.body".to_string());
        return;
    }
    for side in ["width", "height", "depth"] {
        let path = format!("part.body.{side}");
        match body.get(side) {
            None => review.issues.push(unknown_not_explicit(&path, "the size in `mm` with its source, or null when unknown")),
            Some(fact) => review_fact(fact, &path, review),
        }
    }
}

fn review_price(price: Option<&Value>, review: &mut PartReview) {
    let Some(price) = price.filter(|price| !price.is_null()) else {
        return;
    };
    if price.get("date").is_none_or(Value::is_null) {
        review.issues.push(PartIssue::new("price-not-dated", "part.price.date", "a price needs the date it was seen").fix("Give it as YYYY-MM-DD, or set `price` to null."));
    }
    if price.get("link").is_none_or(Value::is_null) {
        review.warnings.push(PartIssue::new("price-no-link", "part.price.link", "this price has no link to where it was seen"));
    }
}

fn review_facts(facts: Option<&Value>, path: &str, review: &mut PartReview) {
    let Some(facts) = facts.and_then(Value::as_object) else {
        return;
    };
    for (name, fact) in facts {
        review_fact(fact, &format!("{path}.{name}"), review);
    }
}

fn review_fact(fact: &Value, path: &str, review: &mut PartReview) {
    if fact.is_null() {
        review.unknowns.push(path.to_string());
        return;
    }
    if fact.get("source").is_none_or(Value::is_null) {
        review.issues.push(PartIssue::new("fact-not-sourced", format!("{path}.source"), "this fact has no source").fix("Name an ID from the part's `sources`, or set the fact to null when you can't back it. Never guess a value."));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn complete() -> Value {
        return json!({
            "id": "x",
            "name": "X",
            "brand": "B",
            "model": null,
            "category": null,
            "unit": "piece",
            "body": { "width": { "value": 10, "unit": "mm", "source": "sheet" }, "height": { "value": 10, "unit": "mm", "source": "sheet" }, "depth": null },
            "image": null,
            "referenceImage": null,
            "material": null,
            "price": { "amount": 1, "currency": "EUR", "date": "2026-11-05", "link": "https://example.com/x" },
            "sources": { "sheet": { "title": "Sheet", "link": "https://example.com/x.pdf", "date": "2026-11-05", "access": "public" } }
        });
    }

    fn codes(part: &Value) -> Vec<(String, String)> {
        return review_part(part).issues.into_iter().map(|issue| (issue.code, issue.path)).collect();
    }

    #[test]
    fn a_complete_part_passes_and_lists_its_unknowns() {
        let review = review_part(&complete());
        assert_eq!(review.issues, []);
        assert_eq!(review.warnings, []);
        assert_eq!(review.unknowns, ["part.body.depth", "part.model"]);
    }

    #[test]
    fn a_missing_key_isnt_an_unknown() {
        let mut part = complete();
        part.as_object_mut().unwrap().remove("brand");
        part["body"].as_object_mut().unwrap().remove("depth");
        assert_eq!(codes(&part), [("unknown-not-explicit".to_string(), "part.brand".to_string()), ("unknown-not-explicit".to_string(), "part.body.depth".to_string())]);
    }

    #[test]
    fn a_fact_needs_a_source() {
        let mut part = complete();
        part["body"]["width"]["source"] = Value::Null;
        part["ports"] = json!([{ "id": "p", "name": "P", "kind": "k", "x": 0, "y": 0, "facts": { "stud": { "value": "M8", "unit": null, "source": null } } }]);
        assert_eq!(codes(&part), [("fact-not-sourced".to_string(), "part.body.width.source".to_string()), ("fact-not-sourced".to_string(), "part.ports.0.facts.stud.source".to_string())]);
    }

    #[test]
    fn a_source_needs_a_link_unless_it_is_private() {
        let mut part = complete();
        part["sources"]["sheet"]["link"] = Value::Null;
        assert_eq!(codes(&part), [("source-not-traceable".to_string(), "part.sources.sheet.link".to_string())]);
        part["sources"]["sheet"]["access"] = json!("private");
        assert!(codes(&part).is_empty());
    }

    #[test]
    fn a_price_needs_a_date() {
        let mut part = complete();
        part["price"]["date"] = Value::Null;
        assert_eq!(codes(&part), [("price-not-dated".to_string(), "part.price.date".to_string())]);
    }

    #[test]
    fn a_behaviour_type_the_core_doesnt_know_is_kept_with_a_warning() {
        let mut part = complete();
        part["behaviours"] = json!([{ "type": "wormhole", "facts": {} }]);
        let review = review_part(&part);
        assert_eq!(review.issues, []);
        assert_eq!(review.warnings[0].code, "behaviour-not-analysed");
    }

    #[test]
    fn something_that_isnt_a_record_says_so() {
        assert_eq!(codes(&json!("nope"))[0].0, "part-not-a-record");
    }
}
