//! The formula language: Notion's formulas 2.0 with `prop("Name")`, methods such as `prop("Name").upper()`,
//! lists, `let`, `current` and `index`, and Notion's functions with Notion's semantics, see
//! crates/kioku-format/SPEC.md, "Rollups and formulas". Mistakes become error values shown in the cell, never failures
//! of the query.

mod functions;
mod parse;
#[cfg(test)]
mod tests;

pub use parse::{parse, prop_names, Expr, Op};

use crate::modules::database::dates::{self, DateValue};
use chrono::NaiveDateTime;
use serde_json::{json, Value};

/// A value while computing: a property's, a rollup's or a formula's
#[derive(Debug, Clone, PartialEq)]
pub enum Val {
    Empty,
    Number(f64),
    Text(String),
    Bool(bool),
    Date(DateValue),
    List(Vec<Val>),
    /// A related row
    Page {
        path: String,
        title: String,
    },
    Error(String),
}

impl Val {
    pub fn is_empty(&self) -> bool {
        return match self {
            Val::Empty => true,
            Val::Text(t) => t.is_empty(),
            Val::List(items) => items.is_empty(),
            _ => false,
        };
    }

    /// What the app receives: dates as written in frontmatter, related rows as `{ path, title }`
    pub fn to_json(&self) -> Value {
        return match self {
            Val::Empty => Value::Null,
            Val::Number(n) => number_json(*n),
            Val::Text(t) => Value::String(t.clone()),
            Val::Bool(b) => Value::Bool(*b),
            Val::Date(d) => d.to_json(),
            Val::List(items) => Value::Array(items.iter().map(Val::to_json).collect()),
            Val::Page { path, title } => json!({ "path": path, "title": title }),
            Val::Error(message) => json!({ "error": message }),
        };
    }

    /// A value SQL can filter and sort by: dates as sortable text, related rows as paths
    pub fn to_sql_json(&self) -> Value {
        return match self {
            Val::Date(d) => Value::String(dates::sort_key(*d)),
            Val::Page { path, .. } => Value::String(path.clone()),
            Val::List(items) => Value::Array(items.iter().map(Val::to_sql_json).collect()),
            Val::Bool(b) => Value::from(*b as i64),
            Val::Error(_) => Value::Null,
            other => other.to_json(),
        };
    }

    /// The value as text, as Notion's `format()` and `+` with text write it: dates as "November 29, 2026"
    fn text(&self) -> String {
        return match self {
            Val::Empty | Val::Error(_) => String::new(),
            Val::Number(n) => match number_json(*n) {
                Value::Number(n) => n.to_string(),
                _ => String::new(),
            },
            Val::Text(t) => t.clone(),
            Val::Bool(b) => b.to_string(),
            Val::Date(d) => {
                let pattern = if d.has_time {
                    "MMMM D, YYYY h:mm A"
                } else {
                    "MMMM D, YYYY"
                };
                match d.end {
                    Some(end) => format!(
                        "{} → {}",
                        dates::format(d.start, pattern),
                        dates::format(end, pattern)
                    ),
                    None => dates::format(d.start, pattern),
                }
            }
            Val::List(items) => items.iter().map(Val::text).collect::<Vec<_>>().join(", "),
            Val::Page { title, .. } => title.clone(),
        };
    }

    fn number(&self) -> Option<f64> {
        return match self {
            Val::Number(n) => Some(*n),
            Val::Bool(b) => Some(*b as i64 as f64),
            Val::Empty => Some(0.0),
            Val::Text(t) => t.trim().parse().ok(),
            _ => None,
        };
    }
}

pub fn number_json(n: f64) -> Value {
    if !n.is_finite() {
        return Value::Null;
    }
    if n.fract() == 0.0 && n.abs() < 1e15 {
        return Value::from(n as i64);
    }
    return serde_json::Number::from_f64(n)
        .map(Value::Number)
        .unwrap_or(Value::Null);
}

/// What a formula needs from the row it runs on
pub trait Context {
    fn prop(&mut self, name: &str) -> Val;
    /// A property of another row, by its path, for `current.prop("Done")` over a relation
    fn page_prop(&mut self, _path: &str, name: &str) -> Val {
        return Val::Error(format!("Can't read {name} of a related page here"));
    }
    fn now(&self) -> NaiveDateTime;
}

/// The names bound while computing: `let`'s, and `current` and `index` in `map`, `filter` and the like
type Scope = Vec<(String, Val)>;

pub fn eval(expr: &Expr, ctx: &mut dyn Context) -> Val {
    return ev(expr, ctx, &mut Vec::new());
}

fn ev(expr: &Expr, ctx: &mut dyn Context, scope: &mut Scope) -> Val {
    return match expr {
        Expr::Number(n) => Val::Number(*n),
        Expr::Text(t) => Val::Text(t.clone()),
        Expr::Bool(b) => Val::Bool(*b),
        Expr::List(items) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                match ev(item, ctx, scope) {
                    Val::Error(m) => return Val::Error(m),
                    v => out.push(v),
                }
            }
            Val::List(out)
        }
        Expr::Prop(name) => ctx.prop(name),
        Expr::PropOf(page, name) => match ev(page, ctx, scope) {
            Val::Page { path, .. } => ctx.page_prop(&path, name),
            Val::Error(m) => Val::Error(m),
            Val::Empty => Val::Empty,
            _ => Val::Error(format!("prop(\"{name}\") reads a page")),
        },
        Expr::Var(name) => scope
            .iter()
            .rev()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.clone())
            .unwrap_or(Val::Empty),
        Expr::Let(pairs, body) => {
            let depth = scope.len();
            for (name, value) in pairs {
                let value = ev(value, ctx, scope);
                if let Val::Error(m) = value {
                    scope.truncate(depth);
                    return Val::Error(m);
                }
                scope.push((name.clone(), value));
            }
            let out = ev(body, ctx, scope);
            scope.truncate(depth);
            out
        }
        Expr::Not(e) => match ev(e, ctx, scope) {
            Val::Error(m) => Val::Error(m),
            v => Val::Bool(!truthy(&v)),
        },
        Expr::Negate(e) => match ev(e, ctx, scope) {
            Val::Error(m) => Val::Error(m),
            Val::Empty => Val::Empty,
            v => v
                .number()
                .map(|n| Val::Number(-n))
                .unwrap_or(Val::Error("- needs a number".into())),
        },
        Expr::Binary(op, a, b) => binary(*op, a, b, ctx, scope),
        Expr::Call(name, args) => functions::call(name, args, ctx, scope),
    };
}

fn truthy(value: &Val) -> bool {
    return match value {
        Val::Bool(b) => *b,
        Val::Number(n) => *n != 0.0,
        other => !other.is_empty(),
    };
}

fn binary(op: Op, a: &Expr, b: &Expr, ctx: &mut dyn Context, scope: &mut Scope) -> Val {
    let left = ev(a, ctx, scope);
    if let Val::Error(m) = left {
        return Val::Error(m);
    }
    // `and` and `or` don't look at the right side when the left decides
    match op {
        Op::And if !truthy(&left) => return Val::Bool(false),
        Op::Or if truthy(&left) => return Val::Bool(true),
        _ => {}
    }
    let right = ev(b, ctx, scope);
    if let Val::Error(m) = right {
        return Val::Error(m);
    }
    return operate(op, left, right);
}

/// An operator on two values, also for `add()`, `larger()` and the other named forms
fn operate(op: Op, left: Val, right: Val) -> Val {
    return match op {
        Op::And | Op::Or => Val::Bool(truthy(&right)),
        Op::Equal => Val::Bool(equal(&left, &right)),
        Op::NotEqual => Val::Bool(!equal(&left, &right)),
        Op::Less | Op::LessEqual | Op::Greater | Op::GreaterEqual => {
            let Some(order) = compare(&left, &right) else {
                return Val::Bool(false);
            };
            Val::Bool(match op {
                Op::Less => order.is_lt(),
                Op::LessEqual => order.is_le(),
                Op::Greater => order.is_gt(),
                _ => order.is_ge(),
            })
        }
        Op::Add if matches!(left, Val::Text(_)) || matches!(right, Val::Text(_)) => {
            Val::Text(format!("{}{}", left.text(), right.text()))
        }
        _ => {
            let (Some(x), Some(y)) = (left.number(), right.number()) else {
                return Val::Error("Arithmetic needs numbers".into());
            };
            let result = match op {
                Op::Add => x + y,
                Op::Subtract => x - y,
                Op::Multiply => x * y,
                Op::Divide => x / y,
                Op::Power => x.powf(y),
                _ => x % y,
            };
            // Dividing by an empty or zero goal shows nothing, like Notion
            if result.is_finite() {
                Val::Number(result)
            } else {
                Val::Empty
            }
        }
    };
}

fn equal(a: &Val, b: &Val) -> bool {
    return match (a, b) {
        (Val::Text(x), Val::Text(y)) => x == y,
        (Val::Date(x), Val::Date(y)) => x.start == y.start,
        (Val::Empty, other) | (other, Val::Empty) => other.is_empty(),
        (Val::List(x), Val::List(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(a, b)| equal(a, b))
        }
        _ => match (a.number(), b.number()) {
            (Some(x), Some(y)) => x == y,
            _ => a == b,
        },
    };
}

fn compare(a: &Val, b: &Val) -> Option<std::cmp::Ordering> {
    return match (a, b) {
        (Val::Text(x), Val::Text(y)) => Some(x.cmp(y)),
        (Val::Date(x), Val::Date(y)) => Some(x.start.cmp(&y.start)),
        _ => a.number()?.partial_cmp(&b.number()?),
    };
}
