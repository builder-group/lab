//! Text compared loosely, without case or accents, as a view's filters compare a value and its options sort: `Ödön`
//! sorts next to `Odon`. Names compare otherwise, keeping accents, see [`crate::names::fold`].
//!
//! ```
//! use kioku_format::text::fold;
//!
//! assert_eq!(fold("Ödön"), fold("odon"));
//! ```

use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Text without case or accents
#[must_use]
pub fn fold(text: &str) -> String {
    folded(text).collect()
}

/// [`fold`] without collecting, for comparing in place
pub fn folded(text: &str) -> impl Iterator<Item = char> + '_ {
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_case_and_accents_but_keeps_other_letters() {
        assert_eq!(fold("Ödön"), "odon");
        assert_eq!(fold("Crème Brûlée"), "creme brulee");
        assert_eq!(fold("Straße"), "straße");
    }
}
