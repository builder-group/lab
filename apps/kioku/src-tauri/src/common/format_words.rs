//! The words the person and agents read for `kioku_format`'s refusals and lists. The crate answers with typed
//! errors and leaves the wording to the app, see `docs/writing-ui.md`.

use kioku_format::frontmatter::Refusal;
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
