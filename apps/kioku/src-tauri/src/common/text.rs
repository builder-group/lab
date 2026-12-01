//! Text compared loosely, without case or accents, as filters, search and sorting compare it: `Ödön` sorts next to
//! `Odon`. Names compare otherwise, see `kioku_format::names::fold`.

use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Text without case or accents
pub fn fold(text: &str) -> String {
    return folded(text).collect();
}

/// `fold` without collecting, for comparing in place
pub fn folded(text: &str) -> impl Iterator<Item = char> + '_ {
    return text
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase);
}
