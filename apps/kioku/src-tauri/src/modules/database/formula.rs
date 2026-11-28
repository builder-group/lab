//! The formula language, a small part of Notion's: `prop("Name")`, numbers, text in quotes, `true` and
//! `false`, arithmetic, comparisons, `and`/`or`/`not` (or `&&`, `||`, `!`) and the functions `if`,
//! `empty`, `round`, `min`, `max`, `now`, `today`, `dateBetween`, `formatDate`, `contains` and `length`.
//! Mistakes become error values shown in the cell, never failures of the query.

use crate::modules::database::dates::{self, DateValue};
use chrono::{Datelike, NaiveDateTime};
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
            Val::Date(d) => Value::String(d.sort_key()),
            Val::Page { path, .. } => Value::String(path.clone()),
            Val::List(items) => Value::Array(items.iter().map(Val::to_sql_json).collect()),
            Val::Bool(b) => Value::from(*b as i64),
            Val::Error(_) => Value::Null,
            other => other.to_json(),
        };
    }

    fn text(&self) -> String {
        return match self {
            Val::Empty | Val::Error(_) => String::new(),
            Val::Number(n) => match number_json(*n) {
                Value::Number(n) => n.to_string(),
                _ => String::new(),
            },
            Val::Text(t) => t.clone(),
            Val::Bool(b) => b.to_string(),
            Val::Date(d) => match d.to_json() {
                Value::String(s) => s,
                other => other.to_string(),
            },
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

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Number(f64),
    Text(String),
    Bool(bool),
    Prop(String),
    Call(String, Vec<Expr>),
    Not(Box<Expr>),
    Negate(Box<Expr>),
    Binary(Op, Box<Expr>, Box<Expr>),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Op {
    Or,
    And,
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
    Add,
    Subtract,
    Multiply,
    Divide,
    Remainder,
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Text(String),
    Name(String),
    Symbol(&'static str),
}

fn tokenize(source: &str) -> Result<Vec<Token>, String> {
    const SYMBOLS: [&str; 18] = [
        "==", "!=", "<=", ">=", "&&", "||", "<", ">", "+", "-", "*", "/", "%", "(", ")", ",", "!",
        "=",
    ];
    let chars: Vec<char> = source.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    'outer: while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '"' || c == '\'' || c == '“' {
            let close = if c == '“' { '”' } else { c };
            let mut text = String::new();
            i += 1;
            while i < chars.len() && chars[i] != close {
                if chars[i] == '\\' && i + 1 < chars.len() {
                    i += 1;
                }
                text.push(chars[i]);
                i += 1;
            }
            if i >= chars.len() {
                return Err("Text is missing its closing quote".into());
            }
            i += 1;
            tokens.push(Token::Text(text));
            continue;
        }
        if c.is_ascii_digit() || (c == '.' && chars.get(i + 1).is_some_and(|d| d.is_ascii_digit()))
        {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            let text: String = chars[start..i].iter().collect();
            tokens.push(Token::Number(
                text.parse()
                    .map_err(|_| format!("{text} is not a number"))?,
            ));
            continue;
        }
        if c.is_alphabetic() || c == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            tokens.push(Token::Name(chars[start..i].iter().collect()));
            continue;
        }
        for symbol in SYMBOLS {
            let matches = symbol
                .chars()
                .enumerate()
                .all(|(k, s)| chars.get(i + k) == Some(&s));
            if matches {
                tokens.push(Token::Symbol(symbol));
                i += symbol.len();
                continue 'outer;
            }
        }
        return Err(format!("Unexpected {c}"));
    }
    return Ok(tokens);
}

pub fn parse(source: &str) -> Result<Expr, String> {
    if source.trim().is_empty() {
        return Err("The formula is empty".into());
    }
    let tokens = tokenize(source)?;
    let mut parser = Parser { tokens, at: 0 };
    let expr = parser.expression(0)?;
    if parser.at < parser.tokens.len() {
        return Err(format!("Unexpected {:?}", parser.tokens[parser.at]));
    }
    return Ok(expr);
}

struct Parser {
    tokens: Vec<Token>,
    at: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        return self.tokens.get(self.at);
    }

    fn next(&mut self) -> Option<Token> {
        let token = self.tokens.get(self.at).cloned();
        self.at += 1;
        return token;
    }

    fn expect(&mut self, symbol: &str) -> Result<(), String> {
        return match self.next() {
            Some(Token::Symbol(s)) if s == symbol => Ok(()),
            _ => Err(format!("Expected {symbol}")),
        };
    }

    fn binary_op(&self) -> Option<(Op, u8)> {
        return match self.peek()? {
            Token::Symbol("||") => Some((Op::Or, 1)),
            Token::Name(n) if n == "or" => Some((Op::Or, 1)),
            Token::Symbol("&&") => Some((Op::And, 2)),
            Token::Name(n) if n == "and" => Some((Op::And, 2)),
            Token::Symbol("==") | Token::Symbol("=") => Some((Op::Equal, 3)),
            Token::Symbol("!=") => Some((Op::NotEqual, 3)),
            Token::Symbol("<") => Some((Op::Less, 4)),
            Token::Symbol("<=") => Some((Op::LessEqual, 4)),
            Token::Symbol(">") => Some((Op::Greater, 4)),
            Token::Symbol(">=") => Some((Op::GreaterEqual, 4)),
            Token::Symbol("+") => Some((Op::Add, 5)),
            Token::Symbol("-") => Some((Op::Subtract, 5)),
            Token::Symbol("*") => Some((Op::Multiply, 6)),
            Token::Symbol("/") => Some((Op::Divide, 6)),
            Token::Symbol("%") => Some((Op::Remainder, 6)),
            _ => None,
        };
    }

    fn expression(&mut self, min: u8) -> Result<Expr, String> {
        let mut left = self.unary()?;
        while let Some((op, precedence)) = self.binary_op() {
            if precedence <= min {
                break;
            }
            self.at += 1;
            let right = self.expression(precedence)?;
            left = Expr::Binary(op, Box::new(left), Box::new(right));
        }
        return Ok(left);
    }

    fn unary(&mut self) -> Result<Expr, String> {
        return match self.peek() {
            Some(Token::Symbol("!")) => {
                self.at += 1;
                Ok(Expr::Not(Box::new(self.unary()?)))
            }
            Some(Token::Name(n)) if n == "not" => {
                self.at += 1;
                Ok(Expr::Not(Box::new(self.unary()?)))
            }
            Some(Token::Symbol("-")) => {
                self.at += 1;
                Ok(Expr::Negate(Box::new(self.unary()?)))
            }
            _ => self.primary(),
        };
    }

    fn primary(&mut self) -> Result<Expr, String> {
        return match self.next() {
            Some(Token::Number(n)) => Ok(Expr::Number(n)),
            Some(Token::Text(t)) => Ok(Expr::Text(t)),
            Some(Token::Symbol("(")) => {
                let inner = self.expression(0)?;
                self.expect(")")?;
                Ok(inner)
            }
            Some(Token::Name(name)) => match name.as_str() {
                "true" => Ok(Expr::Bool(true)),
                "false" => Ok(Expr::Bool(false)),
                _ => {
                    self.expect("(")?;
                    let mut args = Vec::new();
                    if self.peek() != Some(&Token::Symbol(")")) {
                        loop {
                            args.push(self.expression(0)?);
                            if self.peek() == Some(&Token::Symbol(",")) {
                                self.at += 1;
                                continue;
                            }
                            break;
                        }
                    }
                    self.expect(")")?;
                    if name == "prop" {
                        return match args.as_slice() {
                            [Expr::Text(property)] => Ok(Expr::Prop(property.clone())),
                            _ => Err("prop() takes a property name in quotes".into()),
                        };
                    }
                    if !FUNCTIONS.contains(&name.as_str()) {
                        return Err(format!("Unknown function {name}"));
                    }
                    Ok(Expr::Call(name, args))
                }
            },
            Some(token) => Err(format!("Unexpected {token:?}")),
            None => Err("The formula ends too early".into()),
        };
    }
}

const FUNCTIONS: [&str; 11] = [
    "if",
    "empty",
    "round",
    "min",
    "max",
    "now",
    "today",
    "dateBetween",
    "formatDate",
    "contains",
    "length",
];

/// What a formula needs from the row it runs on
pub trait Context {
    fn prop(&mut self, name: &str) -> Val;
    fn now(&self) -> NaiveDateTime;
}

pub fn eval(expr: &Expr, ctx: &mut dyn Context) -> Val {
    return match expr {
        Expr::Number(n) => Val::Number(*n),
        Expr::Text(t) => Val::Text(t.clone()),
        Expr::Bool(b) => Val::Bool(*b),
        Expr::Prop(name) => ctx.prop(name),
        Expr::Not(e) => match eval(e, ctx) {
            Val::Error(m) => Val::Error(m),
            v => Val::Bool(!truthy(&v)),
        },
        Expr::Negate(e) => match eval(e, ctx) {
            Val::Error(m) => Val::Error(m),
            v => v.number().map(|n| Val::Number(-n)).unwrap_or(Val::Empty),
        },
        Expr::Binary(op, a, b) => binary(*op, a, b, ctx),
        Expr::Call(name, args) => call(name, args, ctx),
    };
}

fn truthy(value: &Val) -> bool {
    return match value {
        Val::Bool(b) => *b,
        Val::Number(n) => *n != 0.0,
        other => !other.is_empty(),
    };
}

fn binary(op: Op, a: &Expr, b: &Expr, ctx: &mut dyn Context) -> Val {
    let left = eval(a, ctx);
    if let Val::Error(m) = left {
        return Val::Error(m);
    }
    // `and` and `or` don't look at the right side when the left decides
    match op {
        Op::And if !truthy(&left) => return Val::Bool(false),
        Op::Or if truthy(&left) => return Val::Bool(true),
        _ => {}
    }
    let right = eval(b, ctx);
    if let Val::Error(m) = right {
        return Val::Error(m);
    }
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

fn call(name: &str, args: &[Expr], ctx: &mut dyn Context) -> Val {
    if name == "if" {
        let [condition, then, otherwise] = args else {
            return Val::Error("if() takes a condition and two values".into());
        };
        return match eval(condition, ctx) {
            Val::Error(m) => Val::Error(m),
            c if truthy(&c) => eval(then, ctx),
            _ => eval(otherwise, ctx),
        };
    }
    let values: Vec<Val> = args.iter().map(|a| eval(a, ctx)).collect();
    if let Some(Val::Error(m)) = values.iter().find(|v| matches!(v, Val::Error(_))) {
        return Val::Error(m.clone());
    }
    let arg = |i: usize| values.get(i).cloned().unwrap_or(Val::Empty);
    return match name {
        "empty" => Val::Bool(arg(0).is_empty()),
        "round" => {
            let digits = arg(1).number().unwrap_or(0.0).clamp(0.0, 10.0) as i32;
            let factor = 10f64.powi(digits);
            match arg(0) {
                Val::Empty => Val::Empty,
                v => v
                    .number()
                    .map(|n| Val::Number((n * factor).round() / factor))
                    .unwrap_or(Val::Error("round() needs a number".into())),
            }
        }
        "min" | "max" => {
            let numbers: Vec<f64> = flatten(&values)
                .iter()
                .filter_map(|v| match v {
                    Val::Empty => None,
                    v => v.number(),
                })
                .collect();
            let pick = if name == "min" { f64::min } else { f64::max };
            numbers
                .into_iter()
                .reduce(pick)
                .map(Val::Number)
                .unwrap_or(Val::Empty)
        }
        "now" => Val::Date(DateValue {
            start: ctx.now(),
            end: None,
            has_time: true,
        }),
        "today" => Val::Date(DateValue::day(ctx.now().date())),
        "dateBetween" => {
            let (Val::Date(a), Val::Date(b)) = (arg(0), arg(1)) else {
                return Val::Empty;
            };
            let unit = arg(2).text();
            let minutes = (a.start - b.start).num_minutes() as f64;
            let months = |a: NaiveDateTime, b: NaiveDateTime| {
                let whole = (a.year() - b.year()) * 12 + a.month() as i32 - b.month() as i32;
                // A month only counts once its day is reached, like Notion
                let partial = if whole > 0 && a.day() < b.day() {
                    -1
                } else if whole < 0 && a.day() > b.day() {
                    1
                } else {
                    0
                };
                return (whole + partial) as f64;
            };
            Val::Number(match unit.as_str() {
                "minutes" => minutes,
                "hours" => (minutes / 60.0).trunc(),
                "weeks" => (minutes / (60.0 * 24.0 * 7.0)).trunc(),
                "months" => months(a.start, b.start),
                "years" => (months(a.start, b.start) / 12.0).trunc(),
                _ => (minutes / (60.0 * 24.0)).trunc(),
            })
        }
        "formatDate" => match arg(0) {
            Val::Date(d) => {
                let pattern = match arg(1) {
                    Val::Empty => "D MMM YYYY".to_string(),
                    p => p.text(),
                };
                Val::Text(dates::format(d.start, &pattern))
            }
            Val::Empty => Val::Empty,
            _ => Val::Error("formatDate() needs a date".into()),
        },
        "contains" => {
            let needle = arg(1);
            Val::Bool(match arg(0) {
                Val::List(items) => items.iter().any(|item| {
                    return equal(item, &needle) || item.text() == needle.text();
                }),
                haystack => haystack.text().contains(&needle.text()),
            })
        }
        "length" => match arg(0) {
            Val::List(items) => Val::Number(items.len() as f64),
            v => Val::Number(v.text().chars().count() as f64),
        },
        _ => Val::Error(format!("Unknown function {name}")),
    };
}

fn flatten(values: &[Val]) -> Vec<Val> {
    return values
        .iter()
        .flat_map(|v| match v {
            Val::List(items) => flatten(items),
            other => vec![other.clone()],
        })
        .collect();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    struct Row(HashMap<&'static str, Val>);

    impl Context for Row {
        fn prop(&mut self, name: &str) -> Val {
            return self.0.get(name).cloned().unwrap_or(Val::Empty);
        }
        fn now(&self) -> NaiveDateTime {
            return dates::parse_text("2026-11-27T09:30").unwrap().start;
        }
    }

    fn run(source: &str) -> Val {
        let mut row = Row(HashMap::from([
            ("Completed", Val::Number(3.0)),
            ("Goal", Val::Number(4.0)),
            ("Date", Val::Date(dates::parse_text("2026-11-23").unwrap())),
            ("Tags", Val::List(vec![Val::Text("Health".into())])),
        ]));
        return eval(&parse(source).unwrap(), &mut row);
    }

    #[test]
    fn computes_progress_and_weekday() {
        assert_eq!(
            run(r#"prop("Completed") / prop("Goal")"#),
            Val::Number(0.75)
        );
        assert_eq!(
            run(r#"formatDate(prop("Date"), "dddd")"#),
            Val::Text("Monday".into())
        );
        assert_eq!(run(r#"round(2 / 3 * 100, 1)"#), Val::Number(66.7));
        // An empty goal shows nothing instead of infinity
        assert_eq!(run(r#"prop("Completed") / prop("Missing")"#), Val::Empty);
    }

    #[test]
    fn follows_precedence_and_functions() {
        assert_eq!(run("1 + 2 * 3 == 7 and not false"), Val::Bool(true));
        assert_eq!(
            run(r#"if(contains(prop("Tags"), "Health"), "yes", "no")"#),
            Val::Text("yes".into())
        );
        assert_eq!(
            run(r#"dateBetween(today(), prop("Date"), "days")"#),
            Val::Number(4.0)
        );
        assert_eq!(run(r#"length("Kioku") + max(1, 5, 2)"#), Val::Number(10.0));
        assert_eq!(run(r#"empty(prop("Missing"))"#), Val::Bool(true));
    }

    #[test]
    fn reports_mistakes_as_errors() {
        assert!(parse(r#"prop("Goal"#).is_err());
        assert!(parse("nope(1)").is_err());
        assert!(matches!(run(r#""a" * 2"#), Val::Error(_)));
    }
}
