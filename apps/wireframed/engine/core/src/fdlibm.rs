//! `Math.sin` and `Math.cos` as JavaScript engines compute them: fdlibm 5.3. Rust's own `f64::sin` comes from
//! a different libm, and differs in the last bits.

/// `Math.sin(x)` in JavaScript.
pub fn sin(x: f64) -> f64 {
	let high = high_word(x) & 0x7fff_ffff;
	if high <= 0x3fe9_21fb {
		return kernel_sin(x, 0.0, false);
	}
	if high >= 0x7ff0_0000 {
		return x - x;
	}
	let (quadrant, y0, y1) = rem_pio2(x);
	match quadrant & 3 {
		0 => kernel_sin(y0, y1, true),
		1 => kernel_cos(y0, y1),
		2 => -kernel_sin(y0, y1, true),
		_ => -kernel_cos(y0, y1),
	}
}

/// `Math.cos(x)` in JavaScript.
pub fn cos(x: f64) -> f64 {
	let high = high_word(x) & 0x7fff_ffff;
	if high <= 0x3fe9_21fb {
		return kernel_cos(x, 0.0);
	}
	if high >= 0x7ff0_0000 {
		return x - x;
	}
	let (quadrant, y0, y1) = rem_pio2(x);
	match quadrant & 3 {
		0 => kernel_cos(y0, y1),
		1 => -kernel_sin(y0, y1, true),
		2 => -kernel_cos(y0, y1),
		_ => kernel_sin(y0, y1, true),
	}
}

fn high_word(x: f64) -> i32 {
	(x.to_bits() >> 32) as i32
}

fn with_high_word(x: f64, high: u32) -> f64 {
	f64::from_bits((x.to_bits() & 0xffff_ffff) | (u64::from(high) << 32))
}

fn kernel_sin(x: f64, y: f64, has_tail: bool) -> f64 {
	const S1: f64 = -1.66666666666666324348e-01;
	const S2: f64 = 8.33333333332248946124e-03;
	const S3: f64 = -1.98412698298579493134e-04;
	const S4: f64 = 2.75573137070700676789e-06;
	const S5: f64 = -2.50507602534068634195e-08;
	const S6: f64 = 1.58969099521155010221e-10;

	let high = high_word(x) & 0x7fff_ffff;
	if high < 0x3e40_0000 && x as i32 == 0 {
		return x;
	}
	let z = x * x;
	let v = z * x;
	let r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
	if has_tail { x - ((z * (0.5 * y - v * r) - y) - v * S1) } else { x + v * (S1 + z * r) }
}

fn kernel_cos(x: f64, y: f64) -> f64 {
	const C1: f64 = 4.16666666666666019037e-02;
	const C2: f64 = -1.38888888888741095749e-03;
	const C3: f64 = 2.48015872894767294178e-05;
	const C4: f64 = -2.75573143513906633035e-07;
	const C5: f64 = 2.08757232129817482790e-09;
	const C6: f64 = -1.13596475577881948265e-11;

	let high = high_word(x) & 0x7fff_ffff;
	if high < 0x3e40_0000 && x as i32 == 0 {
		return 1.0;
	}
	let z = x * x;
	let r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
	if high < 0x3fd3_3333 {
		return 1.0 - (0.5 * z - (z * r - x * y));
	}
	let quarter = if high > 0x3fe9_0000 { 0.28125 } else { f64::from_bits(u64::from((high - 0x0020_0000) as u32) << 32) };
	let iz = 0.5 * z - quarter;
	(1.0 - quarter) - (iz - (z * r - x * y))
}

/// The high words of n·π/2 for n in 1..=32, where the quick reduction would lose too much precision.
const NPIO2_HW: [i32; 32] = [
	0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb, 0x401f6a7a, 0x4022d97c, 0x4025fdbb, 0x402921fb, 0x402c463a, 0x402f6a7a, 0x4031475c, 0x4032d97c,
	0x40346b9c, 0x4035fdbb, 0x40378fdb, 0x403921fb, 0x403ab41b, 0x403c463a, 0x403dd85a, 0x403f6a7a, 0x40407e4c, 0x4041475c, 0x4042106c, 0x4042d97c,
	0x4043a28c, 0x40446b9c, 0x404534ac, 0x4045fdbb, 0x4046c6cb, 0x40478fdb, 0x404858eb, 0x404921fb,
];

/// `x` reduced to `y0 + y1` in [-π/4, π/4], with the quadrant it came from. `x` is finite and beyond π/4.
fn rem_pio2(x: f64) -> (i32, f64, f64) {
	const INV_PIO2: f64 = 6.36619772367581382433e-01;
	const PIO2_1: f64 = 1.57079632673412561417e+00;
	const PIO2_1T: f64 = 6.07710050650619224932e-11;
	const PIO2_2: f64 = 6.07710050630396597660e-11;
	const PIO2_2T: f64 = 2.02226624879595063154e-21;
	const PIO2_3: f64 = 2.02226624871116645580e-21;
	const PIO2_3T: f64 = 8.47842766036889956997e-32;

	let signed_high = high_word(x);
	let high = signed_high & 0x7fff_ffff;

	if high < 0x4002_d97c {
		let (sign, quadrant) = if signed_high > 0 { (1.0, 1) } else { (-1.0, -1) };
		let z = x - sign * PIO2_1;
		let (y0, y1) = if high != 0x3ff9_21fb {
			let y0 = z - sign * PIO2_1T;
			(y0, (z - y0) - sign * PIO2_1T)
		} else {
			let z = z - sign * PIO2_2;
			let y0 = z - sign * PIO2_2T;
			(y0, (z - y0) - sign * PIO2_2T)
		};
		return (quadrant, y0, y1);
	}

	if high <= 0x4139_21fb {
		let t = x.abs();
		let n = (t * INV_PIO2 + 0.5) as i32;
		let multiple = f64::from(n);
		let mut r = t - multiple * PIO2_1;
		let mut w = multiple * PIO2_1T;
		let mut y0 = r - w;
		if n >= 32 || high == NPIO2_HW[(n - 1) as usize] {
			let exponent = high >> 20;
			let lost = exponent - ((high_word(y0) >> 20) & 0x7ff);
			if lost > 16 {
				let t = r;
				w = multiple * PIO2_2;
				r = t - w;
				w = multiple * PIO2_2T - ((t - r) - w);
				y0 = r - w;
				let lost = exponent - ((high_word(y0) >> 20) & 0x7ff);
				if lost > 49 {
					let t = r;
					w = multiple * PIO2_3;
					r = t - w;
					w = multiple * PIO2_3T - ((t - r) - w);
					y0 = r - w;
				}
			}
		}
		let y1 = (r - y0) - w;
		return if signed_high < 0 { (-n, -y0, -y1) } else { (n, y0, y1) };
	}

	// Huge: split the magnitude into 24-bit pieces and use the long division by π/2.
	let exponent = (high >> 20) - 1046;
	let mut z = with_high_word(x, (high - (exponent << 20)) as u32);
	let mut pieces = [0.0; 3];
	for piece in pieces.iter_mut().take(2) {
		*piece = f64::from(z as i32);
		z = (z - *piece) * TWO24;
	}
	pieces[2] = z;
	let mut count = 3;
	while pieces[count - 1] == 0.0 {
		count -= 1;
	}
	let (n, y0, y1) = kernel_rem_pio2(&pieces[..count], exponent);
	if signed_high < 0 { (-n, -y0, -y1) } else { (n, y0, y1) }
}

const TWO24: f64 = 1.67772160000000000000e+07;
const TWO_M24: f64 = 5.96046447753906250000e-08;

/// 24 bits at a time of 2/π.
const TWO_OVER_PI: [i32; 66] = [
	0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A, 0x424DD2, 0xE00649, 0x2EEA09,
	0xD1921C, 0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C, 0x7026B4, 0x5F7E41, 0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8,
	0x97FFDE, 0x05980F, 0xEF2F11, 0x8B5A0A, 0x6D1F6D, 0x367ECF, 0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5, 0xF17B3D, 0x0739F7, 0x8A5292,
	0xEA6BFB, 0x5FB11F, 0x8D5D08, 0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E, 0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880,
	0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
];

const PIO2_PIECES: [f64; 8] = [
	1.57079625129699707031e+00,
	7.54978941586159635335e-08,
	5.39030252995776476554e-15,
	3.28200341949774394552e-22,
	1.27065575308067607349e-29,
	1.22933308981111328932e-36,
	2.73370053816464559624e-44,
	2.16741683877804819444e-51,
];

fn scalbn(x: f64, n: i32) -> f64 {
	let mut value = x;
	let mut exponent = n;
	if exponent > 1023 {
		value *= f64::from_bits(0x7fe0_0000_0000_0000);
		exponent -= 1023;
		if exponent > 1023 {
			value *= f64::from_bits(0x7fe0_0000_0000_0000);
			exponent -= 1023;
			exponent = exponent.min(1023);
		}
	} else if exponent < -1022 {
		let tiny = f64::from_bits(0x0010_0000_0000_0000) * 9007199254740992.0;
		value *= tiny;
		exponent += 969;
		if exponent < -1022 {
			value *= tiny;
			exponent += 969;
			exponent = exponent.max(-1022);
		}
	}
	value * f64::from_bits(((1023 + exponent as i64) as u64) << 52)
}

/// fdlibm's `__kernel_rem_pio2` for double precision: long multiplication of `x` by 2/π, 24 bits at a time.
fn kernel_rem_pio2(x: &[f64], e0: i32) -> (i32, f64, f64) {
	const JK_INITIAL: usize = 4;

	let jx = x.len() - 1;
	let jv = ((e0 - 3) / 24).max(0);
	let mut q0 = e0 - 24 * (jv + 1);
	let jv = jv as usize;

	let mut f = [0.0f64; 20];
	for (i, slot) in f.iter_mut().enumerate().take(jx + JK_INITIAL + 1) {
		let at = jv as isize - jx as isize + i as isize;
		*slot = if at < 0 { 0.0 } else { f64::from(TWO_OVER_PI[at as usize]) };
	}
	let mut q = [0.0f64; 20];
	for i in 0..=JK_INITIAL {
		let mut sum = 0.0;
		for (j, piece) in x.iter().enumerate() {
			sum += piece * f[jx + i - j];
		}
		q[i] = sum;
	}

	let mut jk = JK_INITIAL;
	let mut iq = [0i32; 20];
	let mut z;
	let mut n;
	let mut ih;
	loop {
		z = q[jk];
		let mut j = jk;
		let mut i = 0;
		while j > 0 {
			let high_part = f64::from((TWO_M24 * z) as i32);
			iq[i] = (z - TWO24 * high_part) as i32;
			z = q[j - 1] + high_part;
			i += 1;
			j -= 1;
		}

		z = scalbn(z, q0);
		z -= 8.0 * (z * 0.125).floor();
		n = z as i32;
		z -= f64::from(n);
		ih = 0;
		if q0 > 0 {
			let carried = iq[jk - 1] >> (24 - q0);
			n += carried;
			iq[jk - 1] -= carried << (24 - q0);
			ih = iq[jk - 1] >> (23 - q0);
		} else if q0 == 0 {
			ih = iq[jk - 1] >> 23;
		} else if z >= 0.5 {
			ih = 2;
		}

		if ih > 0 {
			n += 1;
			let mut carry = 0;
			for digit in iq.iter_mut().take(jk) {
				let value = *digit;
				if carry == 0 {
					if value != 0 {
						carry = 1;
						*digit = 0x100_0000 - value;
					}
				} else {
					*digit = 0xff_ffff - value;
				}
			}
			if q0 > 0 {
				if q0 == 1 {
					iq[jk - 1] &= 0x7f_ffff;
				} else if q0 == 2 {
					iq[jk - 1] &= 0x3f_ffff;
				}
			}
			if ih == 2 {
				z = 1.0 - z;
				if carry != 0 {
					z -= scalbn(1.0, q0);
				}
			}
		}

		if z == 0.0 {
			let mut all = 0;
			for i in (JK_INITIAL..jk).rev() {
				all |= iq[i];
			}
			if all == 0 {
				let mut extra = 1;
				while iq[jk - extra] == 0 {
					extra += 1;
				}
				for i in (jk + 1)..=(jk + extra) {
					f[jx + i] = f64::from(TWO_OVER_PI[jv + i]);
					let mut sum = 0.0;
					for (j, piece) in x.iter().enumerate() {
						sum += piece * f[jx + i - j];
					}
					q[i] = sum;
				}
				jk += extra;
				continue;
			}
		}
		break;
	}

	let mut last = jk;
	if z == 0.0 {
		last -= 1;
		q0 -= 24;
		while iq[last] == 0 {
			last -= 1;
			q0 -= 24;
		}
	} else {
		z = scalbn(z, -q0);
		if z >= TWO24 {
			let high_part = f64::from((TWO_M24 * z) as i32);
			iq[last] = (z - TWO24 * high_part) as i32;
			last += 1;
			q0 += 24;
			iq[last] = high_part as i32;
		} else {
			iq[last] = z as i32;
		}
	}

	let mut scale = scalbn(1.0, q0);
	for i in (0..=last).rev() {
		q[i] = scale * f64::from(iq[i]);
		scale *= TWO_M24;
	}

	let mut fq = [0.0f64; 20];
	for i in (0..=last).rev() {
		let mut sum = 0.0;
		let mut k = 0;
		while k <= JK_INITIAL && k <= last - i {
			sum += PIO2_PIECES[k] * q[i + k];
			k += 1;
		}
		fq[last - i] = sum;
	}

	let mut sum = 0.0;
	for i in (0..=last).rev() {
		sum += fq[i];
	}
	let y0 = if ih == 0 { sum } else { -sum };
	let mut tail = fq[0] - sum;
	for value in fq.iter().take(last + 1).skip(1) {
		tail += value;
	}
	let y1 = if ih == 0 { tail } else { -tail };
	(n & 7, y0, y1)
}
