use super::*;
use crate::modules::database::dates;
use std::collections::HashMap;

struct Row(HashMap<&'static str, Val>);

impl Context for Row {
    fn prop(&mut self, name: &str) -> Val {
        return self.0.get(name).cloned().unwrap_or(Val::Empty);
    }
    fn page_prop(&mut self, path: &str, name: &str) -> Val {
        return match (path, name) {
            ("Tasks/Fix the gate.md", "Done") => Val::Bool(true),
            ("Tasks/Order tiles.md", "Done") => Val::Bool(false),
            _ => Val::Empty,
        };
    }
    fn now(&self) -> NaiveDateTime {
        // A Friday
        return dates::parse_text("2026-11-27T09:30").unwrap().start;
    }
}

fn date(text: &str) -> Val {
    return Val::Date(dates::parse_text(text).unwrap());
}

fn text(t: &str) -> Val {
    return Val::Text(t.to_string());
}

fn page(title: &str) -> Val {
    return Val::Page {
        path: format!("Tasks/{title}.md"),
        title: title.to_string(),
    };
}

fn run(source: &str) -> Val {
    let mut row = Row(HashMap::from([
        ("Completed", Val::Number(3.0)),
        ("Goal", Val::Number(4.0)),
        ("Date", date("2026-11-23")),
        (
            "Period",
            Val::Date(DateValue {
                end: Some(dates::parse_text("2026-11-29").unwrap().start),
                ..dates::parse_text("2026-11-23").unwrap()
            }),
        ),
        ("Tags", Val::List(vec![text("Health"), text("Work")])),
        ("Person", Val::List(vec![text("Ana Lima")])),
        ("Counter", text("12")),
        ("Done", Val::Bool(true)),
        ("Zero", Val::Number(0.0)),
        (
            "Tasks",
            Val::List(vec![page("Fix the gate"), page("Order tiles")]),
        ),
    ]));
    let expr = parse(source).unwrap_or_else(|e| panic!("{source}: {e}"));
    return eval(&expr, &mut row);
}

fn number(n: f64) -> Val {
    return Val::Number(n);
}

fn list(items: &[f64]) -> Val {
    return Val::List(items.iter().map(|n| Val::Number(*n)).collect());
}

#[test]
fn computes_progress_and_weekday() {
    assert_eq!(run(r#"prop("Completed") / prop("Goal")"#), number(0.75));
    assert_eq!(run(r#"formatDate(prop("Date"), "dddd")"#), text("Monday"));
    assert_eq!(run(r#"round(2 / 3 * 100, 1)"#), number(66.7));
    // An empty goal shows nothing instead of infinity
    assert_eq!(run(r#"prop("Completed") / prop("Missing")"#), Val::Empty);
}

#[test]
fn follows_precedence_and_operators() {
    assert_eq!(run("1 + 2 * 3 == 7 and not false"), Val::Bool(true));
    assert_eq!(run("2 ^ 3 ^ 2"), number(512.0));
    assert_eq!(run("-2 + 10 % 4"), number(0.0));
    assert_eq!(run(r#"true ? "yes" : "no""#), text("yes"));
    assert_eq!(run(r#"1 > 2 ? "a" : 2 > 1 ? "b" : "c""#), text("b"));
    assert_eq!(run("1 /* one */ + 1"), number(2.0));
    assert_eq!(run("1e3 + 2.5E-1"), number(1000.25));
}

#[test]
fn reads_methods_lists_and_variables() {
    assert_eq!(
        run(r#"prop("Tags").join(", ").upper()"#),
        text("HEALTH, WORK")
    );
    assert_eq!(
        run("[1, 2, 3].map(current + index)"),
        list(&[1.0, 3.0, 5.0])
    );
    assert_eq!(run(r#"let(x, 2, x * x)"#), number(4.0));
    assert_eq!(
        run(r#"lets(a, "Hello", b, a + " world", b + "!")"#),
        text("Hello world!")
    );
    // A related row's property, through `current` and as a method
    assert_eq!(
        run(r#"prop("Tasks").filter(current.prop("Done")).length()"#),
        number(1.0)
    );
    assert_eq!(
        run(r#"prop("Tasks").map(current.prop("Done"))"#),
        Val::List(vec![Val::Bool(true), Val::Bool(false)])
    );
}

#[test]
fn reports_mistakes_as_errors() {
    assert!(parse(r#"prop("Goal"#).is_err());
    assert!(parse("nope(1)").is_err());
    assert!(parse("nobody + 1").is_err());
    assert!(parse(r#"prop("Goal").nope()"#).is_err());
    assert!(matches!(run(r#""a" * 2"#), Val::Error(_)));
    assert!(matches!(run(r#"test("a", "(")"#), Val::Error(_)));
}

#[test]
fn logic_functions_follow_notion() {
    assert_eq!(
        run(r#"if(contains(prop("Tags"), "Health"), "yes", "no")"#),
        text("yes")
    );
    assert_eq!(run("ifs(false, 1, false, 2, 3)"), number(3.0));
    assert_eq!(run("ifs(false, 1, true, 2, 3)"), number(2.0));
    assert_eq!(run("ifs(false, 1)"), Val::Empty);
    assert_eq!(run("and(true, 1 > 0)"), Val::Bool(true));
    assert_eq!(run("or(false, 0)"), Val::Bool(false));
    assert_eq!(run("not(true)"), Val::Bool(false));
    assert_eq!(run(r#"equal(1, "1") and unequal(1, 2)"#), Val::Bool(true));
    assert_eq!(run("larger(2, 1) and smallerEq(1, 1)"), Val::Bool(true));
    // Notion counts 0, false, "" and [] as empty
    assert_eq!(run(r#"empty(prop("Missing"))"#), Val::Bool(true));
    assert_eq!(run(r#"empty(prop("Zero"))"#), Val::Bool(true));
    assert_eq!(
        run(r#"empty(false) and empty("") and empty([])"#),
        Val::Bool(true)
    );
    assert_eq!(
        run(r#"empty(prop("Goal")) or empty("a")"#),
        Val::Bool(false)
    );
}

#[test]
fn number_functions_follow_notion() {
    assert_eq!(run("add(1, 2) + subtract(5, 3)"), number(5.0));
    assert_eq!(run("multiply(2, 3) + divide(5, 10)"), number(6.5));
    assert_eq!(run("mod(5, 3) + pow(2, 10)"), number(1026.0));
    assert_eq!(run("unaryMinus(2) + unaryPlus(\"3\")"), number(1.0));
    assert_eq!(run("abs(-10)"), number(10.0));
    assert_eq!(run("ceil(-0.6)"), number(0.0));
    assert_eq!(run("ceil(4.2)"), number(5.0));
    assert_eq!(run("floor(-0.6)"), number(-1.0));
    // Halves round up, as in Notion
    assert_eq!(run("round(-0.6)"), number(-1.0));
    assert_eq!(run("round(-4.5)"), number(-4.0));
    assert_eq!(run("round(2.5)"), number(3.0));
    assert_eq!(run("round(1234, -2)"), number(1200.0));
    assert_eq!(run("sqrt(16) + cbrt(27)"), number(7.0));
    assert_eq!(run("exp(0) + ln(1)"), number(1.0));
    assert_eq!(run("log10(1000) + log2(1024)"), number(13.0));
    assert_eq!(run("sign(-3) + sign(0) + sign(2)"), number(0.0));
    assert_eq!(run("min([1, 2, 3])"), number(1.0));
    assert_eq!(run("max(1, 5, 2)"), number(5.0));
    assert_eq!(run("sum([1, 2], 3)"), number(6.0));
    assert_eq!(run("mean([1, 2, 3], 4, 5)"), number(3.0));
    assert_eq!(run("median(1, 2, 4)"), number(2.0));
    assert_eq!(run("median(1, 2, 3, 4)"), number(2.5));
    assert_eq!(run("round(pi() * 100) + round(e * 100)"), number(586.0));
}

#[test]
fn to_number_reads_text_checkboxes_and_dates() {
    assert_eq!(run(r#"toNumber("42")"#), number(42.0));
    assert_eq!(run(r#"toNumber("12 kg")"#), number(12.0));
    assert_eq!(run(r#"toNumber("none")"#), Val::Empty);
    assert_eq!(
        run(r#"toNumber(prop("Done")) + toNumber(false)"#),
        number(1.0)
    );
    assert_eq!(
        run(r#"toNumber(prop("Counter")) / prop("Goal")"#),
        number(3.0)
    );
    assert_eq!(
        run(r#"toNumber(prop("Date")) == timestamp(prop("Date"))"#),
        Val::Bool(true)
    );
}

#[test]
fn text_functions_follow_notion() {
    assert_eq!(run(r#"length("hello")"#), number(5.0));
    assert_eq!(run(r#"substring("Notion", 0, 3)"#), text("Not"));
    assert_eq!(run(r#"substring("Notion", 3)"#), text("ion"));
    assert_eq!(run(r#"substring("Notion", 4, 1)"#), text("oti"));
    assert_eq!(run(r#"substring("●●●●●", 0, round(5 * 0.4))"#), text("●●"));
    assert_eq!(run(r#"slice("Notion", -3)"#), text("ion"));
    assert_eq!(run(r#"contains("Notion", "ot")"#), Val::Bool(true));
    assert_eq!(run(r#"test("Notion", "N.t")"#), Val::Bool(true));
    assert_eq!(
        run(r#"match("Notion Notion", "Not")"#),
        Val::List(vec![text("Not"), text("Not")])
    );
    assert_eq!(
        run(r#"replace("Notion Notion", "N", "M")"#),
        text("Motion Notion")
    );
    assert_eq!(
        run(r#"replaceAll("Notion 123", "\\d", "")"#),
        text("Notion ")
    );
    assert_eq!(run(r#"lower("NoTion") + upper("a")"#), text("notionA"));
    assert_eq!(run(r#"trim("  a b  ")"#), text("a b"));
    assert_eq!(run(r#"repeat("0", 4)"#), text("0000"));
    assert_eq!(
        run(r#"padStart("7", 3, "0") + padEnd("a", 3, ".")"#),
        text("007a..")
    );
    assert_eq!(
        run(r#"link("Notion", "https://notion.so")"#),
        text("Notion")
    );
    assert_eq!(
        run(r#"style("Notion", "b", "red") + unstyle("!")"#),
        text("Notion!")
    );
    assert_eq!(run(r#"concat("a", "b")"#), text("ab"));
    assert_eq!(
        run(r#"split("apple,pear", ",")"#),
        Val::List(vec![text("apple"), text("pear")])
    );
}

#[test]
fn format_writes_values_as_notion_shows_them() {
    assert_eq!(run("format(1234)"), text("1234"));
    assert_eq!(run("format(0.5) + format(true)"), text("0.5true"));
    assert_eq!(run(r#"format(prop("Date"))"#), text("November 23, 2026"));
    assert_eq!(run(r#"format(now())"#), text("November 27, 2026 9:30 AM"));
    assert_eq!(run(r#"format(prop("Person"))"#), text("Ana Lima"));
    assert_eq!(
        run(r#"join(map(prop("Person"), format(current)), ",")"#),
        text("Ana Lima")
    );
    assert_eq!(
        run(r#""Hi " + join(prop("Tags"), " and ")"#),
        text("Hi Health and Work")
    );
    // The older form, the separator first
    assert_eq!(run(r#"join("-", "a", "b")"#), text("a-b"));
}

#[test]
fn date_parts_follow_notion() {
    let at = r#"parseDate("2026-11-29T22:05")"#;
    assert_eq!(run(&format!("minute({at})")), number(5.0));
    assert_eq!(run(&format!("hour({at})")), number(22.0));
    // 1 for Monday to 7 for Sunday
    assert_eq!(run(&format!("day({at})")), number(7.0));
    assert_eq!(run(&format!("date({at})")), number(29.0));
    assert_eq!(run(&format!("week({at})")), number(48.0));
    assert_eq!(run(&format!("month({at})")), number(11.0));
    assert_eq!(run(&format!("year({at})")), number(2026.0));
    assert_eq!(run("hour(prop(\"Missing\"))"), Val::Empty);
}

#[test]
fn adds_and_subtracts_dates() {
    assert_eq!(
        run(r#"dateAdd(prop("Date"), 7, "days")"#),
        date("2026-11-30")
    );
    assert_eq!(
        run(r#"dateSubtract(prop("Date"), 1, "weeks")"#),
        date("2026-11-16")
    );
    assert_eq!(
        run(r#"dateAdd(parseDate("2026-01-31"), 1, "months")"#),
        date("2026-02-28")
    );
    assert_eq!(
        run(r#"dateAdd(prop("Date"), 1, "quarters")"#),
        date("2027-02-23")
    );
    assert_eq!(
        run(r#"dateAdd(prop("Date"), toNumber("2") + 1, "years")"#),
        date("2029-11-23")
    );
    assert_eq!(
        run(r#"dateAdd(prop("Date"), 90, "minutes")"#),
        date("2026-11-23T01:30")
    );
    assert_eq!(
        run(r#"dateSubtract(now(), 2, "hours")"#),
        date("2026-11-27T07:30")
    );
    // Midnight of today, from now
    assert_eq!(
        run(r#"dateSubtract(dateSubtract(now(), minute(now()), "minutes"), hour(now()), "hours")"#),
        date("2026-11-27T00:00")
    );
    assert!(matches!(
        run(r#"dateAdd(prop("Date"), 1, "eons")"#),
        Val::Error(_)
    ));
}

#[test]
fn counts_between_dates() {
    assert_eq!(
        run(r#"dateBetween(today(), prop("Date"), "days")"#),
        number(4.0)
    );
    assert_eq!(
        run(r#"dateBetween(prop("Date"), today(), "days")"#),
        number(-4.0)
    );
    assert_eq!(
        run(r#"dateBetween(now(), prop("Date"), "hours")"#),
        number(105.0)
    );
    assert_eq!(
        run(r#"dateBetween(parseDate("2026-03-14"), parseDate("2026-01-15"), "months")"#),
        number(1.0)
    );
    assert_eq!(
        run(r#"dateBetween(parseDate("2029-11-22"), prop("Date"), "years")"#),
        number(2.0)
    );
    assert_eq!(
        run(r#"ceil(dateBetween(parseDate("2026-12-01"), now(), "hours") / 24)"#),
        number(4.0)
    );
}

#[test]
fn reads_and_makes_ranges() {
    assert_eq!(run(r#"dateStart(prop("Period"))"#), date("2026-11-23"));
    assert_eq!(run(r#"dateEnd(prop("Period"))"#), date("2026-11-29"));
    // A date without an end is its own end
    assert_eq!(run(r#"dateEnd(prop("Date"))"#), date("2026-11-23"));
    assert_eq!(
        run(r#"dateBetween(dateEnd(prop("Period")), dateStart(prop("Period")), "days")"#),
        number(6.0)
    );
    assert_eq!(
        run(r#"dateRange(prop("Date"), parseDate("2026-11-29"))"#),
        run(r#"prop("Period")"#)
    );
}

#[test]
fn converts_timestamps() {
    assert_eq!(
        run(r#"fromTimestamp(timestamp(now()))"#),
        date("2026-11-27T09:30")
    );
    assert_eq!(run(r#"parseDate("not a date")"#), Val::Empty);
}

#[test]
fn formats_dates_with_moment_tokens() {
    // 23 Nov 2026 is a Monday
    assert_eq!(run(r#"formatDate(prop("Date"), "d")"#), text("1"));
    assert_eq!(run(r#"formatDate(prop("Date"), "L")"#), text("11/23/2026"));
    assert_eq!(
        run(r#"formatDate(prop("Date"), "MMM DD, YYYY")"#),
        text("Nov 23, 2026")
    );
    assert_eq!(run(r#"formatDate(now(), "h:mm A")"#), text("9:30 AM"));
    assert_eq!(
        run(r#"formatDate(prop("Date"), "Do [of] MMMM")"#),
        text("23rd of November")
    );
    // Weeks from Sunday: Sunday 22 Nov starts week 48 of 2026, Saturday 28 Nov ends it
    assert_eq!(
        run(r#"formatDate(parseDate("2026-11-22"), "w")"#),
        text("48")
    );
    assert_eq!(
        run(r#"formatDate(parseDate("2026-11-28"), "w")"#),
        text("48")
    );
    assert_eq!(
        run(r#"formatDate(parseDate("2026-12-31"), "w")"#),
        text("1")
    );
    // A week from Monday, as Notion setups compare it, by the day before
    assert_eq!(
        run(
            r#"formatDate(dateSubtract(prop("Date"), 1, "days"), "w") == formatDate(dateSubtract(now(), 1, "days"), "w")"#
        ),
        Val::Bool(true)
    );
    assert_eq!(
        run(r#"(toNumber(formatDate(prop("Date"), "d")) + 6) % 7"#),
        number(0.0)
    );
}

#[test]
fn list_functions_follow_notion() {
    assert_eq!(run("at([1, 2, 3], 1)"), number(2.0));
    assert_eq!(run("at([1, 2, 3], -1)"), number(3.0));
    assert_eq!(run("first([1, 2]) + last([1, 2])"), number(3.0));
    assert_eq!(run("slice([1, 2, 3], 1, 2)"), list(&[2.0]));
    assert_eq!(run("concat([1, 2], [3, 4])"), list(&[1.0, 2.0, 3.0, 4.0]));
    assert_eq!(run("sort([3, 1, 2])"), list(&[1.0, 2.0, 3.0]));
    assert_eq!(run("sort([1, 3, 2], 0 - current)"), list(&[3.0, 2.0, 1.0]));
    assert_eq!(run("reverse([1, 2])"), list(&[2.0, 1.0]));
    assert_eq!(run("unique([1, 1, 2])"), list(&[1.0, 2.0]));
    assert_eq!(run(r#"includes(prop("Tags"), "Work")"#), Val::Bool(true));
    assert_eq!(run("find([1, 2, 3], current > 1)"), number(2.0));
    assert_eq!(run("find([1, 2, 3], current > 100)"), Val::Empty);
    assert_eq!(run("findIndex([1, 2, 3], current == 3)"), number(2.0));
    assert_eq!(run("findIndex([1], current == 3)"), number(-1.0));
    assert_eq!(run("filter([1, 2, 3], current > 1)"), list(&[2.0, 3.0]));
    assert_eq!(
        run("some([1, 2], current > 1) and not every([1, 2], current > 1)"),
        Val::Bool(true)
    );
    assert_eq!(run("flat([[1, 2], [3]])"), list(&[1.0, 2.0, 3.0]));
    assert_eq!(
        run(r#"count(prop("Tags")) + count([1, 2, 3], current > 1)"#),
        number(4.0)
    );
    assert_eq!(run(r#"length(prop("Tags"))"#), number(2.0));
}

#[test]
fn people_read_as_their_names() {
    assert_eq!(
        run(r#"name(prop("Person"))"#),
        Val::List(vec![text("Ana Lima")])
    );
    assert_eq!(run(r#"email(prop("Person"))"#), Val::Empty);
}

#[test]
fn computes_notion_dashboard_formulas() {
    // A progress bar of ten characters
    assert_eq!(
        run(
            r#"substring("▓▓▓▓▓▓▓▓▓▓", 0, round((prop("Completed") / prop("Goal")) * 10)) + substring("░░░░░░░░░░", 0, round((1 - (prop("Completed") / prop("Goal"))) * 10)) + " " + format(round(prop("Completed") / prop("Goal") * 100)) + "%""#
        ),
        text("▓▓▓▓▓▓▓▓░░░ 75%")
    );
    // A greeting by the hour
    assert_eq!(
        run(
            r#"if((hour(now()) < 12) and (hour(now()) > 4), "Good morning, ", "Hello, ") + join(map(prop("Person"), format(current)), ",") + "!""#
        ),
        text("Good morning, Ana Lima!")
    );
    // The Monday of a week, from any day in it
    assert_eq!(
        run(r#"dateSubtract(now(), ((toNumber(formatDate(now(), "d"))) + 6) % 7, "days")"#),
        date("2026-11-23T09:30")
    );
}
