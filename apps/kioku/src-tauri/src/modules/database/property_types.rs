//! What each property type takes in a view, one table that the query and the window both read: the filter operators
//! it offers in Notion's order and the one a new filter starts with, the calculations a table's foot offers under
//! it, whether its values are worked out on reading, and whether a view groups by it. The window shows them in its
//! own words.

use super::definition::PropertyType;
use super::query::FilterOp;
use serde::Serialize;

/// A function of Notion's Calculate, a table's foot under a column, as `calculate:` in a view names it
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CalculationFunction {
    /// Every row
    Count,
    /// The values, a list's items one by one
    CountValues,
    Empty,
    NotEmpty,
    Sum,
    Average,
    /// The smallest number or the earliest date
    Min,
    Max,
    Checked,
    Unchecked,
    /// The share of rows checked, from 0 to 1
    PercentChecked,
}

impl CalculationFunction {
    const ALL: [CalculationFunction; 11] = [
        CalculationFunction::Count,
        CalculationFunction::CountValues,
        CalculationFunction::Empty,
        CalculationFunction::NotEmpty,
        CalculationFunction::Sum,
        CalculationFunction::Average,
        CalculationFunction::Min,
        CalculationFunction::Max,
        CalculationFunction::Checked,
        CalculationFunction::Unchecked,
        CalculationFunction::PercentChecked,
    ];

    /// The function `calculate:` names, `None` for a name it doesn't know
    pub fn parse(name: &str) -> Option<CalculationFunction> {
        return CalculationFunction::ALL
            .into_iter()
            .find(|function| function.name() == name);
    }

    pub fn name(self) -> &'static str {
        return match self {
            CalculationFunction::Count => "count",
            CalculationFunction::CountValues => "count_values",
            CalculationFunction::Empty => "empty",
            CalculationFunction::NotEmpty => "not_empty",
            CalculationFunction::Sum => "sum",
            CalculationFunction::Average => "average",
            CalculationFunction::Min => "min",
            CalculationFunction::Max => "max",
            CalculationFunction::Checked => "checked",
            CalculationFunction::Unchecked => "unchecked",
            CalculationFunction::PercentChecked => "percent_checked",
        };
    }
}

/// What a property type takes in a view
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TypeRules {
    /// The type, `None` for the title column
    #[serde(rename = "type")]
    pub kind: Option<PropertyType>,
    /// The conditions a filter offers, in Notion's order
    pub operators: Vec<FilterOp>,
    /// The condition a new filter starts with, as in Notion: contains for text, a relative date for a date
    pub default_operator: FilterOp,
    /// The calculations a table's foot offers under it
    pub calculations: Vec<CalculationFunction>,
    /// Whether its values are worked out on reading rather than written in rows, such as a rollup's
    pub is_computed: bool,
    /// Whether a view can group by it, like Notion's boards and grouped tables
    pub is_groupable: bool,
}

/// The rules of the title column, then of every property type
pub fn rules() -> Vec<TypeRules> {
    use PropertyType::*;
    let types = [
        Text,
        Number,
        Select,
        MultiSelect,
        Status,
        Date,
        Checkbox,
        Url,
        Email,
        Phone,
        Files,
        Created,
        Edited,
        Relation,
        Rollup,
        Formula,
    ];
    return std::iter::once(of(None))
        .chain(types.into_iter().map(|kind| of(Some(kind))))
        .collect();
}

fn of(kind: Option<PropertyType>) -> TypeRules {
    use FilterOp::*;
    use PropertyType::*;
    let empty = [IsEmpty, IsNotEmpty];
    let operators: Vec<FilterOp> = match kind {
        // Notion's Files & media filters by whether it has files
        Some(Files) => empty.to_vec(),
        None | Some(Text | Url | Email | Phone) => {
            vec![Is, IsNot, Contains, DoesNotContain, StartsWith, EndsWith]
        }
        Some(Select) => vec![Is, IsNot],
        Some(Status) => vec![Is, IsNot, InGroup],
        Some(MultiSelect | Relation) => vec![Contains, DoesNotContain],
        Some(Number | Rollup | Formula) => vec![Is, IsNot, Above, Below, OnOrAfter, OnOrBefore],
        Some(Date | Created | Edited) => {
            vec![Is, Below, Above, OnOrBefore, OnOrAfter, Between, Within]
        }
        Some(Checkbox) => return rules_of(kind, vec![Is], Is),
    }
    .into_iter()
    .chain(if kind == Some(Files) {
        Vec::new()
    } else {
        empty.to_vec()
    })
    .collect();
    let default_operator = match kind {
        None | Some(Text | Url | Email | Phone | MultiSelect | Relation) => Contains,
        Some(Date | Created | Edited) => Within,
        Some(Files) => IsNotEmpty,
        _ => Is,
    };
    return rules_of(kind, operators, default_operator);
}

fn rules_of(
    kind: Option<PropertyType>,
    operators: Vec<FilterOp>,
    default_operator: FilterOp,
) -> TypeRules {
    use CalculationFunction::*;
    use PropertyType::*;
    // Every column counts; numbers add up and compare, and checkboxes count what is checked. The title counts only.
    let mut calculations = vec![Count, CountValues, Empty, NotEmpty];
    match kind {
        Some(Number) => calculations.extend([Sum, Average, Min, Max]),
        Some(Checkbox) => calculations.extend([Checked, Unchecked, PercentChecked]),
        _ => {}
    }
    return TypeRules {
        kind,
        operators,
        default_operator,
        calculations,
        is_computed: matches!(kind, Some(Created | Edited | Relation | Rollup | Formula)),
        is_groupable: matches!(
            kind,
            Some(Select | Status | MultiSelect | Relation | Checkbox)
        ),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_type_has_rules_whose_default_condition_it_offers() {
        let rules = rules();
        assert_eq!(rules.len(), 17);
        for rule in &rules {
            assert!(
                rule.operators.contains(&rule.default_operator),
                "{:?}",
                rule.kind
            );
        }
        let files = rules
            .iter()
            .find(|r| r.kind == Some(PropertyType::Files))
            .unwrap();
        assert_eq!(files.operators, [FilterOp::IsEmpty, FilterOp::IsNotEmpty]);
    }

    #[test]
    fn a_calculation_reads_as_its_name() {
        for function in CalculationFunction::ALL {
            assert_eq!(CalculationFunction::parse(function.name()), Some(function));
            let json = serde_json::to_value(function).unwrap();
            assert_eq!(json.as_str(), Some(function.name()));
        }
        assert_eq!(CalculationFunction::parse("median"), None);
    }
}
