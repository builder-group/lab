//! Notion's formula functions, with Notion's semantics as its formula reference describes them. Each also works as
//! a method, `x.f(a)` for `f(x, a)`. Functions that take a condition or an expression per item, such as `if`, `map`
//! and `filter`, compute their arguments themselves; the others get their values computed first, and an error in
//! any of them is the result.

use super::{compare, equal, ev, operate, truthy, Context, Expr, Op, Scope, Val};
use crate::modules::database::dates::{self, DateValue};
use chrono::{Datelike, Duration, Local, Months, NaiveDateTime, TimeZone, Timelike};
use regex::Regex;

/// Every function's name, as Notion spells it. `prop`, `let` and `lets` are the parser's.
const FUNCTIONS: &[&str] = &[
    // Logic
    "if",
    "ifs",
    "and",
    "or",
    "not",
    "empty",
    "equal",
    "unequal",
    "larger",
    "largerEq",
    "smaller",
    "smallerEq",
    // Numbers
    "add",
    "subtract",
    "multiply",
    "divide",
    "mod",
    "pow",
    "unaryMinus",
    "unaryPlus",
    "abs",
    "ceil",
    "floor",
    "round",
    "sqrt",
    "cbrt",
    "exp",
    "ln",
    "log10",
    "log2",
    "sign",
    "min",
    "max",
    "sum",
    "mean",
    "median",
    "toNumber",
    "pi",
    "e",
    // Text
    "length",
    "substring",
    "slice",
    "contains",
    "test",
    "match",
    "replace",
    "replaceAll",
    "lower",
    "upper",
    "trim",
    "repeat",
    "padStart",
    "padEnd",
    "link",
    "style",
    "unstyle",
    "format",
    "concat",
    "join",
    "split",
    // Dates
    "now",
    "today",
    "minute",
    "hour",
    "day",
    "date",
    "week",
    "month",
    "year",
    "dateAdd",
    "dateSubtract",
    "dateBetween",
    "dateRange",
    "dateStart",
    "dateEnd",
    "timestamp",
    "fromTimestamp",
    "formatDate",
    "parseDate",
    // Lists
    "at",
    "first",
    "last",
    "sort",
    "reverse",
    "unique",
    "includes",
    "find",
    "findIndex",
    "filter",
    "some",
    "every",
    "map",
    "flat",
    "count",
    // People
    "name",
    "email",
];

pub fn is_function(name: &str) -> bool {
    return FUNCTIONS.contains(&name);
}

pub fn call(name: &str, args: &[Expr], ctx: &mut dyn Context, scope: &mut Scope) -> Val {
    if let Some(value) = lazy(name, args, ctx, scope) {
        return value;
    }
    let mut values = Vec::with_capacity(args.len());
    for arg in args {
        match ev(arg, ctx, scope) {
            Val::Error(m) => return Val::Error(m),
            v => values.push(v),
        }
    }
    return eager(name, &values, ctx);
}

/// The functions that compute their own arguments, `None` for the others
fn lazy(name: &str, args: &[Expr], ctx: &mut dyn Context, scope: &mut Scope) -> Option<Val> {
    let value = |i: usize, ctx: &mut dyn Context, scope: &mut Scope| -> Val {
        return args.get(i).map(|a| ev(a, ctx, scope)).unwrap_or(Val::Empty);
    };
    return Some(match name {
        "if" => {
            if args.len() != 3 {
                return Some(Val::Error("if() takes a condition and two values".into()));
            }
            match value(0, ctx, scope) {
                Val::Error(m) => Val::Error(m),
                c if truthy(&c) => value(1, ctx, scope),
                _ => value(2, ctx, scope),
            }
        }
        // `ifs(c1, v1, c2, v2, …, otherwise)`, empty without `otherwise` when nothing holds
        "ifs" => {
            let mut i = 0;
            while i + 1 < args.len() {
                match value(i, ctx, scope) {
                    Val::Error(m) => return Some(Val::Error(m)),
                    c if truthy(&c) => return Some(value(i + 1, ctx, scope)),
                    _ => i += 2,
                }
            }
            if i < args.len() {
                value(i, ctx, scope)
            } else {
                Val::Empty
            }
        }
        "and" | "or" => {
            let is_and = name == "and";
            for i in 0..args.len() {
                match value(i, ctx, scope) {
                    Val::Error(m) => return Some(Val::Error(m)),
                    v if truthy(&v) != is_and => return Some(Val::Bool(!is_and)),
                    _ => {}
                }
            }
            Val::Bool(is_and)
        }
        "map" | "filter" | "find" | "findIndex" | "some" | "every" | "count" | "sort"
            if args.len() >= 2 =>
        {
            let items = match value(0, ctx, scope) {
                Val::Error(m) => return Some(Val::Error(m)),
                Val::List(items) => items,
                Val::Empty => Vec::new(),
                one => vec![one],
            };
            over_items(name, items, &args[1], ctx, scope)
        }
        _ => return None,
    });
}

/// `map`, `filter` and the others taking an expression of `current` and `index`, computed for each item
fn over_items(
    name: &str,
    items: Vec<Val>,
    expr: &Expr,
    ctx: &mut dyn Context,
    scope: &mut Scope,
) -> Val {
    let mut results = Vec::with_capacity(items.len());
    for (i, item) in items.iter().enumerate() {
        scope.push(("current".into(), item.clone()));
        scope.push(("index".into(), Val::Number(i as f64)));
        let result = ev(expr, ctx, scope);
        scope.truncate(scope.len() - 2);
        if let Val::Error(m) = result {
            return Val::Error(m);
        }
        results.push(result);
    }
    let matches = |r: &Val| truthy(r);
    return match name {
        "map" => Val::List(results),
        "filter" => Val::List(
            items
                .into_iter()
                .zip(&results)
                .filter(|(_, r)| matches(r))
                .map(|(item, _)| item)
                .collect(),
        ),
        "find" => items
            .into_iter()
            .zip(&results)
            .find(|(_, r)| matches(r))
            .map(|(item, _)| item)
            .unwrap_or(Val::Empty),
        "findIndex" => Val::Number(
            results
                .iter()
                .position(matches)
                .map(|i| i as f64)
                .unwrap_or(-1.0),
        ),
        "some" => Val::Bool(results.iter().any(matches)),
        "every" => Val::Bool(results.iter().all(matches)),
        "count" => Val::Number(results.iter().filter(|r| matches(r)).count() as f64),
        // `sort(list, key)` orders the items by each one's key
        _ => {
            let mut pairs: Vec<(Val, Val)> = items.into_iter().zip(results).collect();
            pairs.sort_by(|a, b| order(&a.1, &b.1));
            Val::List(pairs.into_iter().map(|(item, _)| item).collect())
        }
    };
}

fn order(a: &Val, b: &Val) -> std::cmp::Ordering {
    return compare(a, b)
        .or_else(|| Some(a.text().cmp(&b.text())))
        .unwrap_or(std::cmp::Ordering::Equal);
}

fn eager(name: &str, values: &[Val], ctx: &mut dyn Context) -> Val {
    let arg = |i: usize| values.get(i).cloned().unwrap_or(Val::Empty);
    let number = |i: usize| arg(i).number();
    let text = |i: usize| arg(i).text();
    return match name {
        // MARK: Logic
        "not" => Val::Bool(!truthy(&arg(0))),
        "empty" => Val::Bool(is_empty(&arg(0))),
        "equal" => operate(Op::Equal, arg(0), arg(1)),
        "unequal" => operate(Op::NotEqual, arg(0), arg(1)),
        "larger" => operate(Op::Greater, arg(0), arg(1)),
        "largerEq" => operate(Op::GreaterEqual, arg(0), arg(1)),
        "smaller" => operate(Op::Less, arg(0), arg(1)),
        "smallerEq" => operate(Op::LessEqual, arg(0), arg(1)),

        // MARK: Numbers
        "add" => operate(Op::Add, arg(0), arg(1)),
        "subtract" => operate(Op::Subtract, arg(0), arg(1)),
        "multiply" => operate(Op::Multiply, arg(0), arg(1)),
        "divide" => operate(Op::Divide, arg(0), arg(1)),
        "mod" => operate(Op::Remainder, arg(0), arg(1)),
        "pow" => operate(Op::Power, arg(0), arg(1)),
        "unaryMinus" => operate(Op::Subtract, Val::Number(0.0), arg(0)),
        "unaryPlus" => to_number(&arg(0)),
        "abs" => math(&arg(0), f64::abs),
        "ceil" => math(&arg(0), f64::ceil),
        "floor" => math(&arg(0), f64::floor),
        "sqrt" => math(&arg(0), f64::sqrt),
        "cbrt" => math(&arg(0), f64::cbrt),
        "exp" => math(&arg(0), f64::exp),
        "ln" => math(&arg(0), f64::ln),
        "log10" => math(&arg(0), f64::log10),
        "log2" => math(&arg(0), f64::log2),
        "sign" => math(&arg(0), |n| if n == 0.0 { 0.0 } else { n.signum() }),
        "round" => {
            // Halves round up, like JavaScript's `Math.round`, so `round(-4.5)` is -4; places may be negative
            let places = number(1).unwrap_or(0.0).trunc().clamp(-15.0, 15.0) as i32;
            let factor = 10f64.powi(places);
            math(&arg(0), |n| (n * factor + 0.5).floor() / factor)
        }
        "min" | "max" | "sum" | "mean" | "median" => {
            let numbers: Vec<f64> = flatten(values)
                .iter()
                .filter_map(|v| match v {
                    Val::Empty => None,
                    v => v.number(),
                })
                .collect();
            aggregate(name, numbers)
        }
        "toNumber" => to_number(&arg(0)),
        "pi" => Val::Number(std::f64::consts::PI),
        "e" => Val::Number(std::f64::consts::E),

        // MARK: Text
        "length" => match arg(0) {
            Val::List(items) => Val::Number(items.len() as f64),
            v => Val::Number(v.text().chars().count() as f64),
        },
        "substring" => {
            // JavaScript's `substring`: out-of-range ends are clamped, and ends in the wrong order swap
            let chars: Vec<char> = text(0).chars().collect();
            let clamp = |n: Option<f64>, default: usize| {
                n.map(|n| n.max(0.0).min(chars.len() as f64) as usize)
                    .unwrap_or(default)
            };
            let start = clamp(number(1), 0);
            let end = if values.len() > 2 {
                clamp(number(2), chars.len())
            } else {
                chars.len()
            };
            let (from, to) = (start.min(end), start.max(end));
            Val::Text(chars[from..to].iter().collect())
        }
        "slice" => match arg(0) {
            Val::List(items) => {
                let (from, to) = slice_range(items.len(), number(1), values.get(2));
                Val::List(items[from..to].to_vec())
            }
            v => {
                let chars: Vec<char> = v.text().chars().collect();
                let (from, to) = slice_range(chars.len(), number(1), values.get(2));
                Val::Text(chars[from..to].iter().collect())
            }
        },
        "contains" => {
            let needle = arg(1);
            Val::Bool(match arg(0) {
                Val::List(items) => items
                    .iter()
                    .any(|item| equal(item, &needle) || item.text() == needle.text()),
                haystack => haystack.text().contains(&needle.text()),
            })
        }
        "test" => match pattern(&text(1)) {
            Ok(re) => Val::Bool(re.is_match(&text(0))),
            Err(e) => e,
        },
        "match" => match pattern(&text(1)) {
            Ok(re) => Val::List(
                re.find_iter(&text(0))
                    .map(|m| Val::Text(m.as_str().to_string()))
                    .collect(),
            ),
            Err(e) => e,
        },
        "replace" | "replaceAll" => match pattern(&text(1)) {
            Ok(re) => {
                let replacement = text(2);
                let source = text(0);
                Val::Text(if name == "replace" {
                    re.replace(&source, replacement.as_str()).into_owned()
                } else {
                    re.replace_all(&source, replacement.as_str()).into_owned()
                })
            }
            Err(e) => e,
        },
        "lower" => Val::Text(text(0).to_lowercase()),
        "upper" => Val::Text(text(0).to_uppercase()),
        "trim" => Val::Text(text(0).trim().to_string()),
        "repeat" => {
            let times = number(1).unwrap_or(0.0).clamp(0.0, 10_000.0) as usize;
            Val::Text(text(0).repeat(times))
        }
        "padStart" | "padEnd" => {
            let source = text(0);
            let target = number(1).unwrap_or(0.0).clamp(0.0, 10_000.0) as usize;
            let pad: Vec<char> = if values.len() > 2 {
                text(2).chars().collect()
            } else {
                vec![' ']
            };
            let missing = target.saturating_sub(source.chars().count());
            if pad.is_empty() || missing == 0 {
                return Val::Text(source);
            }
            let fill: String = pad.iter().cycle().take(missing).collect();
            Val::Text(if name == "padStart" {
                format!("{fill}{source}")
            } else {
                format!("{source}{fill}")
            })
        }
        // A cell shows text without Notion's links and styles, so these keep the text
        "link" | "style" | "unstyle" => Val::Text(text(0)),
        "format" => Val::Text(text(0)),
        // Lists in Notion 2.0, `concat([1], [2])`; text joined, as before it
        "concat" => {
            if values.iter().all(|v| !matches!(v, Val::List(_))) {
                return Val::Text(values.iter().map(|v| v.text()).collect());
            }
            Val::List(
                values
                    .iter()
                    .flat_map(|v| match v {
                        Val::List(items) => items.clone(),
                        Val::Empty => Vec::new(),
                        other => vec![other.clone()],
                    })
                    .collect(),
            )
        }
        // `join(list, separator)`, and the older `join(separator, a, b, …)`
        "join" => match (arg(0), values.len()) {
            (Val::List(items), _) => Val::Text(
                items
                    .iter()
                    .map(|v| v.text())
                    .collect::<Vec<_>>()
                    .join(&text(1)),
            ),
            (_, n) if n > 2 => Val::Text(
                values[1..]
                    .iter()
                    .map(|v| v.text())
                    .collect::<Vec<_>>()
                    .join(&text(0)),
            ),
            (one, _) => Val::Text(one.text()),
        },
        "split" => {
            let source = text(0);
            let separator = text(1);
            if source.is_empty() {
                return Val::List(Vec::new());
            }
            Val::List(if separator.is_empty() {
                source.chars().map(|c| Val::Text(c.to_string())).collect()
            } else {
                source
                    .split(separator.as_str())
                    .map(|part| Val::Text(part.to_string()))
                    .collect()
            })
        }

        // MARK: Dates
        "now" => Val::Date(DateValue {
            start: ctx.now(),
            end: None,
            has_time: true,
        }),
        "today" => Val::Date(DateValue::day(ctx.now().date())),
        "minute" | "hour" | "day" | "date" | "week" | "month" | "year" => match arg(0) {
            Val::Date(d) => {
                let at = d.start;
                Val::Number(match name {
                    "minute" => at.minute(),
                    "hour" => at.hour(),
                    // 1 for Monday to 7 for Sunday
                    "day" => at.weekday().number_from_monday(),
                    "date" => at.day(),
                    "week" => at.iso_week().week(),
                    "month" => at.month(),
                    _ => at.year() as u32,
                } as f64)
            }
            Val::Empty => Val::Empty,
            _ => Val::Error(format!("{name}() needs a date")),
        },
        "dateAdd" | "dateSubtract" => match arg(0) {
            Val::Date(d) => {
                let amount = number(1).unwrap_or(0.0);
                let amount = if name == "dateSubtract" {
                    -amount
                } else {
                    amount
                };
                match shift_date(d, amount, &text(2)) {
                    Some(shifted) => Val::Date(shifted),
                    None => Val::Error(format!("{name}() can't add {}", text(2))),
                }
            }
            Val::Empty => Val::Empty,
            _ => Val::Error(format!("{name}() needs a date")),
        },
        "dateBetween" => {
            let (Val::Date(a), Val::Date(b)) = (arg(0), arg(1)) else {
                return Val::Empty;
            };
            date_between(a.start, b.start, &text(2))
        }
        "dateRange" => match (arg(0), arg(1)) {
            (Val::Date(a), Val::Date(b)) => Val::Date(DateValue {
                start: a.start,
                end: Some(b.start),
                has_time: a.has_time || b.has_time,
            }),
            (Val::Date(a), Val::Empty) => Val::Date(a),
            _ => Val::Empty,
        },
        "dateStart" | "dateEnd" => match arg(0) {
            Val::Date(d) => {
                let at = if name == "dateEnd" {
                    d.end.unwrap_or(d.start)
                } else {
                    d.start
                };
                Val::Date(DateValue {
                    start: at,
                    end: None,
                    has_time: d.has_time,
                })
            }
            Val::Empty => Val::Empty,
            _ => Val::Error(format!("{name}() needs a date")),
        },
        "timestamp" => match arg(0) {
            Val::Date(d) => timestamp(d.start)
                .map(|ms| Val::Number(ms as f64))
                .unwrap_or(Val::Empty),
            Val::Empty => Val::Empty,
            _ => Val::Error("timestamp() needs a date".into()),
        },
        "fromTimestamp" => match number(0).and_then(from_timestamp) {
            Some(start) => Val::Date(DateValue {
                start,
                end: None,
                has_time: true,
            }),
            None => Val::Empty,
        },
        "formatDate" => match arg(0) {
            Val::Date(d) => {
                let pattern = match arg(1) {
                    Val::Empty => "MMMM D, YYYY".to_string(),
                    p => p.text(),
                };
                Val::Text(dates::format(d.start, &pattern))
            }
            Val::Empty => Val::Empty,
            _ => Val::Error("formatDate() needs a date".into()),
        },
        "parseDate" => parse_date(&text(0)).map(Val::Date).unwrap_or(Val::Empty),

        // MARK: Lists
        "at" => match arg(0) {
            Val::List(items) => {
                let i = number(1).unwrap_or(0.0).trunc() as i64;
                let i = if i < 0 { items.len() as i64 + i } else { i };
                usize::try_from(i)
                    .ok()
                    .and_then(|i| items.get(i).cloned())
                    .unwrap_or(Val::Empty)
            }
            Val::Empty => Val::Empty,
            one if number(1) == Some(0.0) => one,
            _ => Val::Empty,
        },
        "first" | "last" => match arg(0) {
            Val::List(items) => {
                let item = if name == "first" {
                    items.first()
                } else {
                    items.last()
                };
                item.cloned().unwrap_or(Val::Empty)
            }
            one => one,
        },
        "sort" => match arg(0) {
            Val::List(mut items) => {
                items.sort_by(order);
                Val::List(items)
            }
            one => one,
        },
        "reverse" => match arg(0) {
            Val::List(mut items) => {
                items.reverse();
                Val::List(items)
            }
            one => one,
        },
        "unique" => match arg(0) {
            Val::List(items) => {
                let mut out: Vec<Val> = Vec::new();
                for item in items {
                    if !out.iter().any(|seen| equal(seen, &item)) {
                        out.push(item);
                    }
                }
                Val::List(out)
            }
            one => one,
        },
        "includes" => {
            let needle = arg(1);
            Val::Bool(match arg(0) {
                Val::List(items) => items.iter().any(|item| equal(item, &needle)),
                one => equal(&one, &needle),
            })
        }
        "flat" => Val::List(match arg(0) {
            Val::List(items) => items
                .into_iter()
                .flat_map(|item| match item {
                    Val::List(inner) => inner,
                    other => vec![other],
                })
                .collect(),
            Val::Empty => Vec::new(),
            one => vec![one],
        }),
        "count" => match arg(0) {
            Val::List(items) => Val::Number(items.len() as f64),
            Val::Empty => Val::Number(0.0),
            _ => Val::Number(1.0),
        },

        // MARK: People, kept as their names
        "name" => match arg(0) {
            Val::List(items) => Val::List(items.iter().map(|v| Val::Text(v.text())).collect()),
            one => Val::Text(one.text()),
        },
        "email" => Val::Empty,

        _ => Val::Error(format!("Unknown function {name}")),
    };
}

/// Notion's `empty`: no value, empty text or list, 0 and false
fn is_empty(value: &Val) -> bool {
    return match value {
        Val::Number(n) => *n == 0.0,
        Val::Bool(b) => !b,
        other => other.is_empty(),
    };
}

fn math(value: &Val, f: impl Fn(f64) -> f64) -> Val {
    return match value {
        Val::Empty => Val::Empty,
        v => match v.number().map(f) {
            Some(n) if n.is_finite() => Val::Number(n),
            Some(_) => Val::Empty,
            None => Val::Error("This function needs a number".into()),
        },
    };
}

fn aggregate(name: &str, mut numbers: Vec<f64>) -> Val {
    if numbers.is_empty() {
        return if name == "sum" {
            Val::Number(0.0)
        } else {
            Val::Empty
        };
    }
    let count = numbers.len() as f64;
    return Val::Number(match name {
        "min" => numbers.iter().copied().fold(f64::INFINITY, f64::min),
        "max" => numbers.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        "sum" => numbers.iter().sum(),
        "mean" => numbers.iter().sum::<f64>() / count,
        _ => {
            numbers.sort_by(|a, b| a.total_cmp(b));
            let mid = numbers.len() / 2;
            if numbers.len().is_multiple_of(2) {
                (numbers[mid - 1] + numbers[mid]) / 2.0
            } else {
                numbers[mid]
            }
        }
    });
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

/// Notion's `toNumber`: text read as a number, `true` as 1, a date as its milliseconds since 1970
fn to_number(value: &Val) -> Val {
    return match value {
        Val::Number(n) => Val::Number(*n),
        Val::Bool(b) => Val::Number(*b as i64 as f64),
        Val::Date(d) => timestamp(d.start)
            .map(|ms| Val::Number(ms as f64))
            .unwrap_or(Val::Empty),
        Val::Text(t) => leading_number(t).map(Val::Number).unwrap_or(Val::Empty),
        Val::List(items) if items.len() == 1 => to_number(&items[0]),
        Val::Page { title, .. } => leading_number(title).map(Val::Number).unwrap_or(Val::Empty),
        Val::Empty | Val::List(_) | Val::Error(_) => Val::Empty,
    };
}

/// The number text starts with, as JavaScript's `parseFloat` reads it: "12 kg" is 12
fn leading_number(text: &str) -> Option<f64> {
    let text = text.trim();
    if let Ok(n) = text.parse::<f64>() {
        return n.is_finite().then_some(n);
    }
    let end = text
        .char_indices()
        .take_while(|(i, c)| c.is_ascii_digit() || *c == '.' || (*i == 0 && "+-".contains(*c)))
        .map(|(i, c)| i + c.len_utf8())
        .last()?;
    return text[..end].parse().ok();
}

/// A JavaScript `slice`'s range: negative ends count from the end
fn slice_range(len: usize, start: Option<f64>, end: Option<&Val>) -> (usize, usize) {
    let at = |n: f64| {
        let n = n.trunc();
        let n = if n < 0.0 { len as f64 + n } else { n };
        return n.clamp(0.0, len as f64) as usize;
    };
    let from = at(start.unwrap_or(0.0));
    let to = end.and_then(Val::number).map(at).unwrap_or(len);
    return (from, to.max(from));
}

fn pattern(source: &str) -> Result<Regex, Val> {
    return Regex::new(source).map_err(|_| Val::Error(format!("{source} isn't a pattern")));
}

/// A date moved by an amount of a unit, Notion's `dateAdd`. Months and longer keep the day, or take the month's
/// last day, as Notion does; days and longer count whole units.
fn shift_date(date: DateValue, amount: f64, unit: &str) -> Option<DateValue> {
    let unit = unit.trim().trim_end_matches('s');
    let whole = amount.round() as i64;
    let months = |n: i64| {
        return move |at: NaiveDateTime| {
            return if n >= 0 {
                at.checked_add_months(Months::new(n as u32))
            } else {
                at.checked_sub_months(Months::new(n.unsigned_abs() as u32))
            };
        };
    };
    let duration = |d: Duration| move |at: NaiveDateTime| at.checked_add_signed(d);
    let (shift, adds_time): (Box<dyn Fn(NaiveDateTime) -> Option<NaiveDateTime>>, bool) = match unit
    {
        "year" => (Box::new(months(whole * 12)), false),
        "quarter" => (Box::new(months(whole * 3)), false),
        "month" => (Box::new(months(whole)), false),
        "week" => (Box::new(duration(Duration::days(whole * 7))), false),
        "day" => (Box::new(duration(Duration::days(whole))), false),
        "hour" => (
            Box::new(duration(Duration::milliseconds(
                (amount * 3_600_000.0) as i64,
            ))),
            true,
        ),
        "minute" => (
            Box::new(duration(Duration::milliseconds((amount * 60_000.0) as i64))),
            true,
        ),
        "second" => (
            Box::new(duration(Duration::milliseconds((amount * 1000.0) as i64))),
            true,
        ),
        "millisecond" => (
            Box::new(duration(Duration::milliseconds(amount as i64))),
            true,
        ),
        _ => return None,
    };
    let start = shift(date.start)?;
    let end = match date.end {
        Some(end) => Some(shift(end)?),
        None => None,
    };
    return Some(DateValue {
        start,
        end,
        has_time: date.has_time || (adds_time && amount != 0.0),
    });
}

/// `a` minus `b` in whole units, Notion's `dateBetween`, counted toward zero
fn date_between(a: NaiveDateTime, b: NaiveDateTime, unit: &str) -> Val {
    let ms = (a - b).num_milliseconds() as f64;
    let months = || {
        let whole = (a.year() - b.year()) * 12 + a.month() as i32 - b.month() as i32;
        // A month only counts once its day and time are reached, like Notion
        let rest_a = (a.day(), a.time());
        let rest_b = (b.day(), b.time());
        let partial = if whole > 0 && rest_a < rest_b {
            -1
        } else if whole < 0 && rest_a > rest_b {
            1
        } else {
            0
        };
        return (whole + partial) as f64;
    };
    let unit = unit.trim().trim_end_matches('s');
    return Val::Number(
        match unit {
            "year" => months() / 12.0,
            "quarter" => months() / 3.0,
            "month" => months(),
            "week" => ms / (7.0 * 86_400_000.0),
            "hour" => ms / 3_600_000.0,
            "minute" => ms / 60_000.0,
            "second" => ms / 1000.0,
            "millisecond" => ms,
            _ => ms / 86_400_000.0,
        }
        .trunc()
            + 0.0,
    );
}

/// Milliseconds since 1970 of a local date and time
fn timestamp(at: NaiveDateTime) -> Option<i64> {
    return Local
        .from_local_datetime(&at)
        .earliest()
        .map(|t| t.timestamp_millis());
}

/// A local date and time from milliseconds since 1970, without its seconds, as Notion's `fromTimestamp`
fn from_timestamp(ms: f64) -> Option<NaiveDateTime> {
    let at = Local
        .timestamp_millis_opt(ms as i64)
        .single()?
        .naive_local();
    return at.with_second(0)?.with_nanosecond(0);
}

/// An ISO 8601 date, with or without a time and an offset, as Notion's `parseDate`
fn parse_date(text: &str) -> Option<DateValue> {
    let text = text.trim();
    if let Some(date) = dates::parse_text(text) {
        return Some(date);
    }
    let at = chrono::DateTime::parse_from_rfc3339(text)
        .ok()?
        .with_timezone(&Local)
        .naive_local();
    return Some(DateValue {
        start: at,
        end: None,
        has_time: true,
    });
}
