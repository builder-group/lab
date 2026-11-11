//! Numbers and strings behave as they do in JavaScript, because the app reads the engine's answers there.
//! The expected values are what a JavaScript engine answers.

use wireframed_core::routing::js_collections::sort_numbers;
use wireframed_core::{fdlibm, jsinterop};

#[test]
fn sin_and_cos() {
	let cases = [
		(0.0, 0.0, 1.0),
		(1.0, 0.8414709848078965, 0.5403023058681398),
		(-1.0, -0.8414709848078965, 0.5403023058681398),
		(1e22, -0.8522008497671888, 0.523214785395139),
		(std::f64::consts::PI, 1.2246467991473532e-16, -1.0),
	];
	for (x, sin, cos) in cases {
		assert_eq!(fdlibm::sin(x).to_bits(), f64::to_bits(sin), "sin({x})");
		assert_eq!(fdlibm::cos(x).to_bits(), f64::to_bits(cos), "cos({x})");
	}
}

#[test]
fn numbers_print() {
	let cases = [
		(0.1 + 0.2, "0.30000000000000004"),
		(1e21, "1e+21"),
		(1e-7, "1e-7"),
		(0.000001, "0.000001"),
		(-0.0, "0"),
		(100.0, "100"),
		(123456789012345680000.0, "123456789012345680000"),
		(5e-324, "5e-324"),
		(f64::NAN, "NaN"),
		(f64::INFINITY, "Infinity"),
	];
	for (x, text) in cases {
		assert_eq!(jsinterop::number_to_string(x), text);
	}
}

#[test]
fn numbers_sort_and_nan_stays_put() {
	let mut numbers = [3.0, 1.0, 2.0];
	sort_numbers(&mut numbers);
	assert_eq!(numbers, [1.0, 2.0, 3.0]);

	let mut with_nan = [f64::NAN, 1.0];
	sort_numbers(&mut with_nan);
	assert!(with_nan[0].is_nan());
	assert_eq!(with_nan[1], 1.0);
}

#[test]
fn to_fixed_rounds_the_stored_value() {
	let cases = [(1.005, 2, "1.00"), (2.5, 0, "3"), (1.45, 1, "1.4"), (-0.0001, 2, "-0.00"), (1e21, 2, "1e+21"), (0.0, 2, "0.00"), (1234.5678, 1, "1234.6")];
	for (x, digits, text) in cases {
		assert_eq!(jsinterop::to_fixed(x, digits), text, "{x} to {digits}");
	}
}

#[test]
fn text_parses() {
	for (text, number) in [("12.5A", 12.5), (" 3", 3.0), (".5", 0.5), ("1e3x", 1000.0), ("Infinityx", f64::INFINITY)] {
		assert_eq!(jsinterop::parse_float(text), number, "parseFloat({text:?})");
	}
	assert_eq!(jsinterop::parse_float("-0").to_bits(), (-0.0_f64).to_bits());
	assert!(jsinterop::parse_float("abc").is_nan());
	assert!(jsinterop::parse_float("").is_nan());

	for (text, number) in [("", 0.0), (" 12 ", 12.0), ("0x10", 16.0), ("1e3", 1000.0), ("-Infinity", f64::NEG_INFINITY), ("0b11", 3.0)] {
		assert_eq!(jsinterop::string_to_number(text), number, "Number({text:?})");
	}
	assert!(jsinterop::string_to_number("12a").is_nan());
}

#[test]
fn strings_compare_by_utf16() {
	let cases = [("", "", 0), ("a", "b", -1), ("b", "a", 1), ("🔋", "\u{ffff}", -1), ("\u{ffff}", "🔋", 1), ("a🔋", "a\u{e000}", -1)];
	for (a, b, order) in cases {
		assert_eq!(jsinterop::compare_strings(a, b) as i64, order, "{a:?} against {b:?}");
	}
}
