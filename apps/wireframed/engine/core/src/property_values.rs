//! Reading numbers out of property text such as `"~12.5 V"`.

use crate::jsinterop::parse_float;

/// The number a property's text starts with: an optional `~`, an optional sign, digits, then optional decimals.
/// Anything else, including a number too large for a double, gives `None`.
pub fn extract_leading_number(text: &str) -> Option<f64> {
	let trimmed = text.trim_start();
	let unmarked = match trimmed.strip_prefix('~') {
		Some(rest) => rest.trim_start(),
		None => trimmed,
	};
	let bytes = unmarked.as_bytes();
	let digits_from = |start: usize| start + bytes[start..].iter().take_while(|byte| byte.is_ascii_digit()).count();

	let sign = usize::from(matches!(bytes.first(), Some(b'+' | b'-')));
	let whole_end = digits_from(sign);
	if whole_end == sign {
		return None;
	}
	let end = if bytes.get(whole_end) == Some(&b'.') {
		let fraction_end = digits_from(whole_end + 1);
		if fraction_end > whole_end + 1 { fraction_end } else { whole_end }
	} else {
		whole_end
	};
	Some(parse_float(&unmarked[..end])).filter(|number| number.is_finite())
}
