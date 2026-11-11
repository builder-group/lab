//! JavaScript's number and string semantics, which the engine's answers follow.

use std::cmp::Ordering;

use serde_json::Value;

/// `a < b` for JavaScript strings: by UTF-16 code unit. This differs from Rust's byte order only when an
/// astral character meets one in the range U+E000 to U+FFFF.
pub fn compare_strings(a: &str, b: &str) -> Ordering {
	a.encode_utf16().cmp(b.encode_utf16())
}

/// `Number(value)` for a parsed JSON value. Arrays join their elements with commas first, as JS does, except that
/// a nested array or object gives NaN.
pub fn value_to_number(value: &Value) -> f64 {
	match value {
		Value::Null => 0.0,
		Value::Bool(flag) => f64::from(u8::from(*flag)),
		Value::Number(number) => number.as_f64().unwrap_or(f64::NAN),
		Value::String(text) => string_to_number(text),
		Value::Array(items) => {
			let mut parts = Vec::with_capacity(items.len());
			for item in items {
				parts.push(match item {
					Value::Null => String::new(),
					Value::Bool(flag) => flag.to_string(),
					Value::Number(number) => number_to_string(number.as_f64().unwrap_or(f64::NAN)),
					Value::String(text) => text.clone(),
					Value::Array(_) | Value::Object(_) => return f64::NAN,
				});
			}
			string_to_number(&parts.join(","))
		}
		Value::Object(_) => f64::NAN,
	}
}

/// `String(value)` for a parsed JSON value. Inside arrays, `null` is empty, as `join` has it.
pub fn value_to_string(value: &Value) -> String {
	match value {
		Value::Null => "null".to_string(),
		Value::Bool(flag) => flag.to_string(),
		Value::Number(number) => number_to_string(number.as_f64().unwrap_or(f64::NAN)),
		Value::String(text) => text.clone(),
		Value::Array(items) => {
			let parts: Vec<String> = items.iter().map(|item| if item.is_null() { String::new() } else { value_to_string(item) }).collect();
			parts.join(",")
		}
		Value::Object(_) => "[object Object]".to_string(),
	}
}

/// JavaScript truthiness of a parsed JSON value.
pub fn value_is_truthy(value: &Value) -> bool {
	match value {
		Value::Null => false,
		Value::Bool(flag) => *flag,
		Value::Number(number) => number.as_f64().is_some_and(|number| number != 0.0 && !number.is_nan()),
		Value::String(text) => !text.is_empty(),
		Value::Array(_) | Value::Object(_) => true,
	}
}

/// `Number(text)` in JavaScript: the whole string has to be a number, unlike `parseFloat`.
pub fn string_to_number(text: &str) -> f64 {
	let trimmed = text.trim_matches(is_js_whitespace);
	if trimmed.is_empty() {
		return 0.0;
	}
	for (prefix, radix) in [("0x", 16), ("0o", 8), ("0b", 2)] {
		let Some(prefix_of) = trimmed.get(..2) else { continue };
		if prefix_of.eq_ignore_ascii_case(prefix) {
			let digits = &trimmed[2..];
			if digits.is_empty() {
				return f64::NAN;
			}
			let mut total = 0.0;
			for digit in digits.chars() {
				match digit.to_digit(radix) {
					Some(value) => total = total * f64::from(radix) + f64::from(value),
					None => return f64::NAN,
				}
			}
			return total;
		}
	}
	let (negative, unsigned) = match trimmed.strip_prefix('-') {
		Some(rest) => (true, rest),
		None => (false, trimmed.strip_prefix('+').unwrap_or(trimmed)),
	};
	let magnitude = if unsigned == "Infinity" {
		f64::INFINITY
	} else if !unsigned.is_empty() && decimal_literal_len(unsigned) == unsigned.len() {
		unsigned.parse().unwrap_or(f64::NAN)
	} else {
		f64::NAN
	};
	if negative { -magnitude } else { magnitude }
}

/// `String(value)` in JavaScript.
pub fn number_to_string(value: f64) -> String {
	if value.is_nan() {
		return "NaN".to_string();
	}
	if value == 0.0 {
		return "0".to_string();
	}
	if value.is_infinite() {
		return if value < 0.0 { "-Infinity" } else { "Infinity" }.to_string();
	}
	if value < 0.0 {
		return format!("-{}", number_to_string(-value));
	}

	// Rust's {:e} and JavaScript both give the shortest digits that round-trip.
	let scientific = format!("{value:e}");
	let (mantissa, exponent) = scientific.split_once('e').expect("{:e} always emits an exponent");
	let exponent: i32 = exponent.parse().expect("{:e} always emits an integer exponent");
	let digits: String = mantissa.chars().filter(|&digit| digit != '.').collect();
	let digit_count = digits.len() as i32;
	let point = exponent + 1;

	if digit_count <= point && point <= 21 {
		format!("{digits}{}", "0".repeat((point - digit_count) as usize))
	} else if 0 < point && point <= 21 {
		let (whole, fraction) = digits.split_at(point as usize);
		format!("{whole}.{fraction}")
	} else if -6 < point && point <= 0 {
		format!("0.{}{digits}", "0".repeat(-point as usize))
	} else {
		let sign = if exponent < 0 { '-' } else { '+' };
		let (first, rest) = digits.split_at(1);
		let fraction = if rest.is_empty() { String::new() } else { format!(".{rest}") };
		format!("{first}{fraction}e{sign}{}", exponent.abs())
	}
}

/// `value.toFixed(digits)` in JavaScript. Ties round away from zero on the exact binary value,
/// where Rust's `{:.n}` rounds them to even.
pub fn to_fixed(value: f64, digits: usize) -> String {
	if value.is_nan() {
		return "NaN".to_string();
	}
	if value.abs() >= 1e21 {
		return number_to_string(value);
	}

	// No f64 has more than 1074 fractional digits, so this prints the exact value.
	let exact = format!("{:.1100}", value.abs());
	let (whole, fraction) = exact.split_once('.').expect("precision > 0 always emits a point");
	let (kept, dropped) = fraction.split_at(digits);

	let mut text = format!("{whole}{kept}");
	let mut whole_len = whole.len();
	if dropped.as_bytes().first().is_some_and(|&digit| digit > b'4') {
		whole_len += round_up_decimal(&mut text);
	}
	if digits > 0 {
		text.insert(whole_len, '.');
	}
	if value < 0.0 {
		text.insert(0, '-');
	}
	text
}

/// Adds one in the last place of a string of decimal digits. Returns how many digits it grew by.
fn round_up_decimal(digits: &mut String) -> usize {
	let mut bytes = std::mem::take(digits).into_bytes();
	let mut position = bytes.len();
	let carried_out = loop {
		if position == 0 {
			break true;
		}
		position -= 1;
		if bytes[position] == b'9' {
			bytes[position] = b'0';
		} else {
			bytes[position] += 1;
			break false;
		}
	};
	if carried_out {
		bytes.insert(0, b'1');
	}
	*digits = String::from_utf8(bytes).expect("only ASCII digits were written");
	usize::from(carried_out)
}

/// `parseFloat(text)` in JavaScript.
pub fn parse_float(text: &str) -> f64 {
	let trimmed = text.trim_start_matches(is_js_whitespace);
	let (negative, unsigned) = match trimmed.strip_prefix('-') {
		Some(rest) => (true, rest),
		None => (false, trimmed.strip_prefix('+').unwrap_or(trimmed)),
	};
	let magnitude = if unsigned.starts_with("Infinity") {
		f64::INFINITY
	} else {
		let prefix = &unsigned[..decimal_literal_len(unsigned)];
		prefix.parse().unwrap_or(f64::NAN)
	};
	if negative { -magnitude } else { magnitude }
}

/// `Math.min(a, b)` in JavaScript: NaN if either is, and -0 is below +0. `f64::min` differs on both.
pub fn math_min(a: f64, b: f64) -> f64 {
	if a.is_nan() || b.is_nan() {
		f64::NAN
	} else if b < a || (b == 0.0 && a == 0.0 && b.is_sign_negative()) {
		b
	} else {
		a
	}
}

/// `Math.max(a, b)` in JavaScript: NaN if either is, and +0 is above -0. `f64::max` differs on both.
pub fn math_max(a: f64, b: f64) -> f64 {
	if a.is_nan() || b.is_nan() {
		f64::NAN
	} else if b > a || (b == 0.0 && a == 0.0 && b.is_sign_positive()) {
		b
	} else {
		a
	}
}

/// `Math.round(x)` in JavaScript: halves go up, not away from zero, and what rounds to zero keeps the sign. Not finite
/// is unchanged.
pub fn math_round(value: f64) -> f64 {
	if !value.is_finite() {
		return value;
	}
	let nearest = value.round();
	let rounded = if value - nearest == 0.5 { nearest + 1.0 } else { nearest };
	if rounded == 0.0 && value.is_sign_negative() { -0.0 } else { rounded }
}

/// `Math.hypot(x, y)`, scaled by the larger magnitude, without the compensated summation
/// V8 uses, so it can differ from Node in the last bit. An infinity beats a NaN. `f64::hypot` rounds differently.
pub fn math_hypot(x: f64, y: f64) -> f64 {
	let (x, y) = (x.abs(), y.abs());
	if x == f64::INFINITY || y == f64::INFINITY {
		return f64::INFINITY;
	}
	if x.is_nan() || y.is_nan() {
		return f64::NAN;
	}
	let largest = if x > y { x } else { y };
	if largest == 0.0 {
		return 0.0;
	}
	let (x, y) = (x / largest, y / largest);
	largest * (x * x + y * y).sqrt()
}

/// JavaScript's WhiteSpace and LineTerminator characters.
fn is_js_whitespace(character: char) -> bool {
	matches!(character as u32, 0x09..=0x0d | 0x20 | 0xa0 | 0x1680 | 0x2000..=0x200a | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}

/// The length of the longest prefix of `text` that is a decimal literal, or zero if there is none.
fn decimal_literal_len(text: &str) -> usize {
	let bytes = text.as_bytes();
	let digits_from = |start: usize| start + bytes[start..].iter().take_while(|byte| byte.is_ascii_digit()).count();

	let whole_end = digits_from(0);
	let mut end = whole_end;
	if bytes.get(whole_end) == Some(&b'.') {
		let fraction_end = digits_from(whole_end + 1);
		if whole_end == 0 && fraction_end == 1 {
			return 0;
		}
		end = fraction_end;
	} else if whole_end == 0 {
		return 0;
	}

	if matches!(bytes.get(end), Some(b'e' | b'E')) {
		let sign = usize::from(matches!(bytes.get(end + 1), Some(b'+' | b'-')));
		let exponent_end = digits_from(end + 1 + sign);
		if exponent_end > end + 1 + sign {
			end = exponent_end;
		}
	}
	end
}
