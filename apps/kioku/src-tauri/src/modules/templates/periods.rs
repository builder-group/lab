//! The days and periods a repeating template makes pages for: when a repeat is due, what its page is named, and the
//! date property's value, the day or the period as a range. Weeks are ISO weeks, Monday to Sunday.

use crate::modules::database::definition::{Period, Repeat, Weekday};
use crate::modules::templates::render;
use chrono::{Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime};
use serde_json::{json, Value};

/// The page a repeat makes for one occurrence
#[derive(Debug, Clone, PartialEq)]
pub struct Occurrence {
    /// The day it is due, which the template's variables mean, and which a device remembers it made
    pub day: NaiveDate,
    /// The new page's name
    pub title: String,
    /// For the database's first date property: the day, or the period as a `{ start, end }` range
    pub value: Value,
}

/// The page's name when a repeat has no `title:`, matching how Kioku names day and week pages
pub fn default_title(every: Period) -> &'static str {
    return match every {
        Period::Day => "{{date:iso}}",
        Period::Week => "{{week}}",
        Period::Month => "{{month}}",
        Period::Quarter => "{{quarter}}",
        Period::Year => "{{year}}",
    };
}

/// ISO 8601 week, such as `2026-W48`; the week's Thursday decides its year
pub fn iso_week(day: NaiveDate) -> String {
    let week = day.iso_week();
    return format!("{}-W{:02}", week.year(), week.week());
}

/// The first and last day of the day, week, month, quarter or year `day` is in
pub fn range(every: Period, day: NaiveDate) -> (NaiveDate, NaiveDate) {
    let first_of = |month: u32| NaiveDate::from_ymd_opt(day.year(), month, 1).unwrap_or(day);
    let months_later = |start: NaiveDate, months: u32| {
        let next = start
            .checked_add_months(chrono::Months::new(months))
            .unwrap_or(start);
        return next - Duration::days(1);
    };
    return match every {
        Period::Day => (day, day),
        Period::Week => {
            let monday = day - Duration::days(day.weekday().num_days_from_monday() as i64);
            (monday, monday + Duration::days(6))
        }
        Period::Month => {
            let start = first_of(day.month());
            (start, months_later(start, 1))
        }
        Period::Quarter => {
            let start = first_of(day.month() - (day.month() - 1) % 3);
            (start, months_later(start, 3))
        }
        Period::Year => {
            let start = first_of(1);
            (start, months_later(start, 12))
        }
    };
}

/// The repeat's page for the day `day`, due or not, as ⌘J opens it ahead of its time
pub fn occurrence(repeat: &Repeat, day: NaiveDate) -> Occurrence {
    let title = repeat
        .title
        .as_deref()
        .unwrap_or(default_title(repeat.every));
    let value = match repeat.every {
        Period::Day => json!(iso(day)),
        every => {
            let (start, end) = range(every, day);
            json!({ "start": iso(start), "end": iso(end) })
        }
    };
    let vars = render::Vars {
        span: range(repeat.every, day),
        ..render::Vars::new(day, "")
    };
    return Occurrence {
        day,
        title: render::render(title, &vars),
        value,
    };
}

/// The page a repeat is due to have made by `now`: today's, or the current week's, month's, quarter's or year's,
/// once its day and time have come. `None` before then, since earlier periods aren't made up for.
pub fn due(repeat: &Repeat, now: NaiveDateTime) -> Option<Occurrence> {
    let day = due_day(repeat, now.date())?;
    let is_time_due = day < now.date() || now.time() >= start_time(repeat);
    return is_time_due.then(|| occurrence(repeat, day));
}

/// The first moment after `now` a repeat is due, within a year. The window waits for it to run the repeats again.
pub fn next_due(repeat: &Repeat, now: NaiveDateTime) -> Option<NaiveDateTime> {
    let today = now.date();
    return (0..=366)
        .map(|n| today + Duration::days(n))
        .filter(|day| due_day(repeat, *day) == Some(*day))
        .map(|day| day.and_time(start_time(repeat)))
        .find(|moment| *moment > now);
}

/// The day in `today`'s period the repeat is due on: today for a daily one, the latest chosen weekday of the week
/// up to today, the month's chosen day (its last in a shorter month), or the quarter's or year's first day
fn due_day(repeat: &Repeat, today: NaiveDate) -> Option<NaiveDate> {
    let day = match repeat.every {
        Period::Day => today,
        Period::Week => {
            let weekday = today.weekday().num_days_from_monday();
            let chosen = repeat
                .weekdays
                .as_deref()
                .unwrap_or(&[Weekday::Monday])
                .iter()
                .map(|d| *d as u32)
                .filter(|d| *d <= weekday)
                .max()?;
            today - Duration::days((weekday - chosen) as i64)
        }
        Period::Month => {
            let (start, end) = range(Period::Month, today);
            let wanted = repeat.day.unwrap_or(1).clamp(1, end.day());
            start + Duration::days((wanted - 1) as i64)
        }
        Period::Quarter | Period::Year => range(repeat.every, today).0,
    };
    return (day <= today).then_some(day);
}

/// `at:` of a repeat, from the start of the day without one or with one that doesn't read as a time
fn start_time(repeat: &Repeat) -> NaiveTime {
    return repeat
        .at
        .as_deref()
        .and_then(|at| NaiveTime::parse_from_str(at, "%H:%M").ok())
        .unwrap_or(NaiveTime::MIN);
}

pub fn iso(day: NaiveDate) -> String {
    return day.format("%Y-%m-%d").to_string();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    fn at(text: &str) -> NaiveDateTime {
        return NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M").unwrap();
    }

    fn repeat(every: Period) -> Repeat {
        return Repeat {
            template: "T".to_string(),
            every,
            weekdays: None,
            day: None,
            at: None,
            title: None,
        };
    }

    #[test]
    fn weeks_take_the_year_of_their_thursday() {
        assert_eq!(iso_week(day("2027-01-01")), "2026-W53");
        assert_eq!(iso_week(day("2025-12-29")), "2026-W01");
        assert_eq!(iso_week(day("2026-11-28")), "2026-W48");
        assert_eq!(
            range(Period::Week, day("2026-01-01")),
            (day("2025-12-29"), day("2026-01-04"))
        );
        assert_eq!(
            range(Period::Week, day("2026-11-01")),
            (day("2026-10-26"), day("2026-11-01"))
        );
    }

    #[test]
    fn months_quarters_and_years_end_on_their_last_day() {
        let date = day("2026-02-14");
        assert_eq!(
            range(Period::Month, date),
            (day("2026-02-01"), day("2026-02-28"))
        );
        assert_eq!(range(Period::Month, day("2028-02-29")).1, day("2028-02-29"));
        assert_eq!(
            range(Period::Quarter, day("2026-11-30")),
            (day("2026-10-01"), day("2026-12-31"))
        );
        assert_eq!(
            range(Period::Quarter, date),
            (day("2026-01-01"), day("2026-03-31"))
        );
        assert_eq!(
            range(Period::Year, date),
            (day("2026-01-01"), day("2026-12-31"))
        );
    }

    #[test]
    fn a_repeat_is_due_from_its_day_and_time_and_never_for_earlier_periods() {
        // Saturday 28 November 2026
        let now = at("2026-11-28T10:00");
        let daily = repeat(Period::Day);
        let due_today = due(&daily, now).unwrap();
        assert_eq!(due_today.title, "2026-11-28");
        assert_eq!(due_today.value, json!("2026-11-28"));
        let later = Repeat {
            at: Some("11:00".to_string()),
            ..daily.clone()
        };
        assert_eq!(due(&later, now), None);
        assert_eq!(next_due(&later, now), Some(at("2026-11-28T11:00")));
        assert_eq!(next_due(&daily, now), Some(at("2026-11-29T00:00")));

        // The latest chosen weekday so far this week, and nothing before the week's first chosen day
        let weekly = Repeat {
            weekdays: Some(vec![Weekday::Monday, Weekday::Thursday]),
            ..repeat(Period::Week)
        };
        let this_week = due(&weekly, now).unwrap();
        assert_eq!(this_week.day, day("2026-11-26"));
        assert_eq!(this_week.title, "2026-W48");
        assert_eq!(
            this_week.value,
            json!({ "start": "2026-11-23", "end": "2026-11-29" })
        );
        let sundays = Repeat {
            weekdays: Some(vec![Weekday::Sunday]),
            ..repeat(Period::Week)
        };
        assert_eq!(due(&sundays, now), None);
        assert_eq!(next_due(&sundays, now), Some(at("2026-11-29T00:00")));

        // A month's day, the last day in a shorter month
        let monthly = Repeat {
            day: Some(31),
            ..repeat(Period::Month)
        };
        assert_eq!(due(&monthly, now), None);
        assert_eq!(
            due(&monthly, at("2026-11-30T09:00")).unwrap().title,
            "2026-11"
        );
        assert_eq!(next_due(&monthly, now), Some(at("2026-11-30T00:00")));
        assert_eq!(
            due(&monthly, at("2026-11-30T09:00")).unwrap().value,
            json!({ "start": "2026-11-01", "end": "2026-11-30" })
        );

        let quarter = due(&repeat(Period::Quarter), now).unwrap();
        assert_eq!(
            (quarter.day, quarter.title.as_str()),
            (day("2026-10-01"), "2026-Q4")
        );
        let yearly = Repeat {
            title: Some("Review {{year}}".to_string()),
            ..repeat(Period::Year)
        };
        assert_eq!(due(&yearly, now).unwrap().title, "Review 2026");
        assert_eq!(next_due(&yearly, now), Some(at("2027-01-01T00:00")));
    }

    #[test]
    fn an_occurrence_ahead_of_its_time_is_named_by_its_day() {
        let daily = Repeat {
            at: Some("23:00".to_string()),
            ..repeat(Period::Day)
        };
        assert_eq!(occurrence(&daily, day("2026-11-28")).title, "2026-11-28");
    }

    #[test]
    fn a_title_with_date_formats_names_the_period_from_its_first_to_its_last_day() {
        // Due on Thursdays, the page is still named by the whole week
        let weekly = Repeat {
            weekdays: Some(vec![Weekday::Thursday]),
            title: Some("{{start:DD.MM}} - {{end:DD.MM}}".to_string()),
            ..repeat(Period::Week)
        };
        let week = due(&weekly, at("2026-12-03T09:00")).unwrap();
        assert_eq!(week.title, "30.11 - 06.12");
        assert_eq!(
            week.value,
            json!({ "start": "2026-11-30", "end": "2026-12-06" })
        );
        let monthly = Repeat {
            title: Some("{{start:MMMM YYYY}}".to_string()),
            ..repeat(Period::Month)
        };
        assert_eq!(
            occurrence(&monthly, day("2026-12-17")).title,
            "December 2026"
        );
    }
}
