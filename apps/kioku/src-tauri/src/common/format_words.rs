//! The words the person and agents read for `kioku_format`'s refusals and problems. The crate answers with typed
//! errors and leaves the wording to the app, see `docs/writing-ui.md`.

use kioku_format::frontmatter::Refusal;
use kioku_format::layout::{DATABASE_FILE, SETTINGS_FILE};
use kioku_format::versions::{Family, TagProblem, WriteError, TAG_KEY};
use kioku_format::views::ViewType;

/// A frontmatter that can't be changed, naming the page by `name`
pub fn refusal(refusal: Refusal, name: &str) -> String {
    return match refusal {
        Refusal::Unreadable => format!(
            "The frontmatter of {name} can't be read, so its properties can't be changed. Fix the YAML at the top of the page first."
        ),
        _ => format!(
            "The properties of {name} can't be changed without changing more of its frontmatter. Change them in the file by hand."
        ),
    };
}

/// Why a file, named by `subject`, in a newer format can't be changed
pub fn newer(subject: &str, family: Family, version: u32) -> String {
    return format!(
        "{subject} is in a newer format, {}, than this version of Kioku reads, so it can't be changed here. Update Kioku to change it.",
        family.tag(version)
    );
}

/// A refused write of the file at `path`, of `family`
pub fn write_refusal(path: &str, family: Family, error: &WriteError) -> String {
    return match error {
        WriteError::NotYaml(error) => format!(
            "{path} doesn't read as YAML ({error}), so it was not written. Check its indentation and quotes."
        ),
        WriteError::Newer { version, .. } => newer(path, family, *version),
        _ => format!(
            "{path} holds keys such as `{}`, and this text has none, so it was not written",
            match family {
                Family::Database => "properties:",
                _ => "favorites:",
            }
        ),
    };
}

/// The layouts' names in words, "table, board, list or gallery", for messages and guides
pub fn view_types() -> String {
    let names: Vec<&str> = ViewType::ALL.iter().map(|kind| kind.name()).collect();
    return listed(&names, "or");
}

/// Names in words, "a, b and c" with `and` "and", for messages and guides that list one of Rust's own lists
pub fn listed(names: &[&str], and: &str) -> String {
    return match names.split_last() {
        Some((last, [])) => last.to_string(),
        Some((last, rest)) => format!("{} {and} {last}", rest.join(", ")),
        None => String::new(),
    };
}

/// A word list of `kioku_format::database`'s, such as every property type, in words with `and`
pub fn words<T: Copy>(all: &[T], name: fn(T) -> &'static str) -> String {
    let names: Vec<&str> = all.iter().map(|word| name(*word)).collect();
    return listed(&names, "and");
}

/// A `$kioku:` tag that doesn't read as one of `family`'s, which then reads as the current version
pub fn tag_problem(problem: &TagProblem, family: Family) -> String {
    let current = family.tag(family.current());
    return match problem {
        TagProblem::NotText => format!(
            "`{TAG_KEY}:` names the file's format, such as `{TAG_KEY}: {}`; it reads as {current}",
            family.tag(1)
        ),
        TagProblem::OtherFamily { tag } => format!(
            "`{TAG_KEY}: {tag}` is the tag of another kind of file; a {} has `{TAG_KEY}: {current}`",
            match family {
                Family::Workspace => SETTINGS_FILE,
                _ => DATABASE_FILE,
            }
        ),
        TagProblem::NoVersion { tag } => {
            format!("`{TAG_KEY}: {tag}` has no version number; it reads as {current}")
        }
        TagProblem::NotATag { tag } => format!(
            "`{TAG_KEY}: {tag}` isn't a format such as {}; it reads as {current}",
            family.tag(1)
        ),
        _ => format!("{problem}; it reads as {current}"),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_layouts_read_as_a_list_in_words() {
        let words = view_types();
        assert!(words.starts_with("table, board, "), "{words}");
        let last = ViewType::ALL[ViewType::ALL.len() - 1].name();
        assert!(words.ends_with(&format!(" or {last}")), "{words}");
    }
}
