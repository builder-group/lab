//! Units as distinct types, so metres can't be added to millimetres by accident. Each serializes as a plain number.

use serde::{Deserialize, Serialize};
use specta::Type;

/// A number with one unit. `UNIT` is the spelling packs and project files use in a fact's `unit`.
pub trait Quantity: Copy {
    const UNIT: &'static str;
    fn new(value: f64) -> Self;
    fn get(self) -> f64;
}

macro_rules! quantity {
    ($name:ident, $unit:literal) => {
        #[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Serialize, Deserialize, Type)]
        #[serde(transparent)]
        pub struct $name(#[specta(type = specta_typescript::Number)] pub f64);

        impl Quantity for $name {
            const UNIT: &'static str = $unit;

            fn new(value: f64) -> Self {
                return Self(value);
            }

            fn get(self) -> f64 {
                return self.0;
            }
        }

        impl std::ops::Add for $name {
            type Output = Self;

            fn add(self, other: Self) -> Self {
                return Self(self.0 + other.0);
            }
        }
    };
}

quantity!(Millimetres, "mm");
quantity!(Metres, "m");
quantity!(SquareMillimetres, "mm2");
quantity!(Amps, "A");
quantity!(Volts, "V");
quantity!(Watts, "W");
quantity!(AmpHours, "Ah");
quantity!(Litres, "L");
quantity!(LitresPerMinute, "L/min");
quantity!(Bar, "bar");
quantity!(Celsius, "degC");
quantity!(Milliohms, "mohm");
quantity!(AmpSquaredSeconds, "A2s");
quantity!(Percent, "%");
quantity!(Ratio, "ratio");
quantity!(Kilograms, "kg");

impl Millimetres {
    pub fn to_metres(self) -> Metres {
        return Metres(self.0 / 1000.0);
    }
}

impl Metres {
    pub const ZERO: Metres = Metres(0.0);
}
