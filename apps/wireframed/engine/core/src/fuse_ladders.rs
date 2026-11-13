//! The ratings fuses and breakers come in, and choosing one for a current.

use serde::Deserialize;

use crate::tables::fuse_ladders as ladders;
use crate::wire_sizing::{BufferArgs, SizingBuffers};

/// Ratings within this of a limit count as meeting it, so a rating computed in floats isn't lost to rounding.
const RATING_TOLERANCE: f64 = 1e-9;

/// The ratings a family comes in. An unknown family gets the general ladder of every common rating. AC breakers follow
/// the installation standard: American standards use the American rating series.
pub fn ladder_for_family(family: &str, standard: Option<&str>) -> &'static [f64] {
	match family {
		"blade" => &ladders::BLADE,
		"mc4" => &ladders::MC4,
		"midi" => &ladders::MIDI,
		"mega" => &ladders::MEGA,
		"anl" => &ladders::ANL,
		"class-t" => &ladders::CLASS_T,
		"mrbf" => &ladders::MRBF,
		"maxi" => &ladders::MAXI,
		"pv-mcb" => &ladders::PV_MCB,
		"dc-mcb" => &ladders::DC_MCB,
		"dc-breaker-inline" => &ladders::DC_BREAKER_INLINE,
		"clb-breaker" => &ladders::CLB_BREAKER,
		"a-series-breaker" => &ladders::A_SERIES_BREAKER,
		"class-cc" => &ladders::CLASS_CC,
		"mnepv" => &ladders::MNEPV,
		"mnepv-600" => &ladders::MNEPV_600,
		"ac-mcb" if matches!(standard, Some("nec" | "abyc")) => &ladders::AC_MCB_US,
		"ac-mcb" => &ladders::AC_MCB,
		_ => &ladders::STANDARD,
	}
}

/// The rating that covers a current, and how the ladder had to bend to give it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RatingPick {
	pub rating: f64,
	/// The current is above the top rung, so `rating` is too small for it.
	pub above_top: bool,
	/// The current is below the bottom rung, so `rating` is more than it asked for.
	pub below_bottom: bool,
}

/// The lowest rung at or above `amps`. With no ladder to choose from, `amps` itself. Not a number takes the top rung.
pub fn rating_at_or_above(amps: f64, ladder: &[f64]) -> RatingPick {
	let Some(&bottom) = ladder.first() else {
		return RatingPick { rating: amps, above_top: false, below_bottom: false };
	};
	if amps <= bottom {
		return RatingPick { rating: bottom, above_top: false, below_bottom: amps < bottom };
	}
	match ladder.iter().find(|rung| amps <= **rung) {
		Some(&rating) => RatingPick { rating, above_top: false, below_bottom: false },
		None => RatingPick { rating: *ladder.last().expect("non-empty, checked above"), above_top: true, below_bottom: false },
	}
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BreakerAtMostArgs {
	pub draw_amps: f64,
	pub continuous: bool,
	#[serde(default)]
	pub ceiling_amps: Option<f64>,
	pub family: String,
	#[serde(default)]
	pub installation_standard: Option<String>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

/// The largest breaker allowed for a draw: normally the rating covering the buffered draw. When that rating is over
/// the ceiling or off the ladder, the largest rung that is under the ceiling and still covers the unbuffered draw, so
/// stepping down gives up the buffer before it gives up the draw.
pub fn breaker_at_most(args: &BreakerAtMostArgs) -> Option<f64> {
	let buffers = SizingBuffers::from_args(args.buffers.as_ref());
	let buffer = if args.continuous { buffers.continuous } else { buffers.non_continuous };
	let ladder = ladder_for_family(&args.family, args.installation_standard.as_deref());
	let ceiling = args.ceiling_amps.unwrap_or(f64::INFINITY) + RATING_TOLERANCE;
	let pick = rating_at_or_above(args.draw_amps * buffer, ladder);
	if !pick.above_top && pick.rating <= ceiling {
		return Some(pick.rating);
	}
	ladder.iter().rev().find(|rung| ceiling >= **rung && **rung + RATING_TOLERANCE >= args.draw_amps).copied()
}
