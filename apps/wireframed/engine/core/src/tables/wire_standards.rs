//! The electrical standards: ampacity, derating and installation tables, with the citations shown to the user. Lookups depend
//! on the order of the rows.

/// By conductor temperature rating, then by gauge, amps. Gauges sort as text.
pub type GaugeAmpacities = &'static [(u32, &'static [(&'static str, f64)])];
/// By conductor temperature rating, then by size in mm², amps.
pub type MetricAmpacities = &'static [(u32, &'static [(f64, f64)])];
/// (what is being looked up, derating factor), ascending.
pub type FactorSteps = &'static [(f64, f64)];

pub struct InstallationMethod {
	pub id: &'static str,
	pub label: &'static str,
	pub citation: &'static str,
	pub factor: f64,
	/// A cap on the temperature column this method may rate at, such as NM-B cable's 60 °C.
	pub max_ampacity_column_c: Option<u32>,
	/// A method with its own table, such as NEC free air.
	pub ampacity: Option<MethodAmpacity>,
}

pub struct MethodAmpacity {
	pub awg: GaugeAmpacities,
	pub metric: MetricAmpacities,
	pub citation: &'static str,
}

/// Where the standard's own published gauges stop, and where sizes above that came from.
pub struct PublishedMaximum {
	pub awg: &'static str,
	pub extension_citation: &'static str,
}

pub struct MinimumConductor {
	pub awg: &'static str,
	pub citation: &'static str,
}

/// NEC 110.14(C): at or under the threshold, ampacity may not exceed the low column; above it, the high one.
pub struct TerminationLimit {
	pub citation: &'static str,
	pub threshold_amps: f64,
	pub low_column_c: u32,
	pub high_column_c: u32,
}

pub struct ElectricalStandard {
	pub id: &'static str,
	pub label: &'static str,
	pub short_label: &'static str,
	pub ampacity_awg: GaugeAmpacities,
	pub ampacity_metric: MetricAmpacities,
	pub ampacity_citation: &'static str,
	pub published_maximum: Option<PublishedMaximum>,
	/// By ambient °C.
	pub ambient: FactorSteps,
	/// By conductor temperature rating, then ambient °C. Empty when the standard has only the one table.
	pub ambient_by_rating: &'static [(u32, FactorSteps)],
	pub ambient_citation: &'static str,
	/// By how many are grouped.
	pub grouping: FactorSteps,
	pub grouping_citation: &'static str,
	/// The grouping table counts conductors, not circuits.
	pub grouping_counts_conductors: bool,
	pub voltage_drop_critical: f64,
	pub voltage_drop_non_critical: f64,
	/// The temperature voltage drop assumes. `None` means the conductor's own rating.
	pub conductor_temp_c: Option<f64>,
	pub conductor_temp_citation: &'static str,
	/// Resistivity given directly rather than worked out from temperature.
	pub resistivity_ohm_cmil_per_ft: Option<f64>,
	pub continuous_factor: f64,
	pub continuous_citation: &'static str,
	pub methods: &'static [InstallationMethod],
	pub default_method_id: &'static str,
	pub default_temp_rating: u32,
	pub default_ambient_c: f64,
	pub dc_minimum_mm2: f64,
	pub dc_minimum_citation: &'static str,
	pub minimum_conductor: Option<MinimumConductor>,
	pub termination_limit: Option<TerminationLimit>,
}

/// Metric conductor sizes in mm², smallest first.
pub const METRIC_SIZES: [f64; 21] = [0.5, 0.75, 1.0, 1.5, 2.5, 4.0, 6.0, 10.0, 16.0, 25.0, 35.0, 50.0, 70.0, 95.0, 120.0, 150.0, 185.0, 240.0, 300.0, 400.0, 500.0];

pub const STANDARDS: [ElectricalStandard; 3] = [
ElectricalStandard {
	id: "abyc",
	label: "ABYC E-11 (US marine)",
	short_label: "ABYC",
	ampacity_awg: &[
		(60, &[("1", 165.0), ("2", 140.0), ("3", 120.0), ("4", 105.0), ("6", 80.0), ("8", 55.0), ("10", 40.0), ("12", 25.0), ("14", 20.0), ("16", 15.0), ("18", 10.0), ("1/0", 195.0), ("1000 kcmil", 780.0), ("2/0", 225.0), ("250 kcmil", 340.0), ("3/0", 260.0), ("300 kcmil", 375.0), ("350 kcmil", 420.0), ("4/0", 300.0), ("400 kcmil", 455.0), ("500 kcmil", 515.0), ("600 kcmil", 575.0), ("700 kcmil", 630.0), ("750 kcmil", 655.0)]),
		(75, &[("1", 195.0), ("2", 170.0), ("3", 145.0), ("4", 125.0), ("6", 95.0), ("8", 65.0), ("10", 40.0), ("12", 25.0), ("14", 20.0), ("16", 15.0), ("18", 10.0), ("1/0", 230.0), ("1000 kcmil", 935.0), ("2/0", 265.0), ("250 kcmil", 405.0), ("3/0", 310.0), ("300 kcmil", 445.0), ("350 kcmil", 505.0), ("4/0", 360.0), ("400 kcmil", 545.0), ("500 kcmil", 620.0), ("600 kcmil", 690.0), ("700 kcmil", 755.0), ("750 kcmil", 785.0)]),
		(90, &[("1", 210.0), ("2", 180.0), ("3", 155.0), ("4", 135.0), ("6", 100.0), ("8", 70.0), ("10", 55.0), ("12", 40.0), ("14", 30.0), ("16", 25.0), ("18", 20.0), ("1/0", 245.0), ("1000 kcmil", 1055.0), ("2/0", 285.0), ("250 kcmil", 455.0), ("3/0", 330.0), ("300 kcmil", 500.0), ("350 kcmil", 570.0), ("4/0", 385.0), ("400 kcmil", 615.0), ("500 kcmil", 700.0), ("600 kcmil", 780.0), ("700 kcmil", 850.0), ("750 kcmil", 885.0)]),
		(105, &[("1", 245.0), ("2", 210.0), ("3", 180.0), ("4", 160.0), ("6", 120.0), ("8", 80.0), ("10", 60.0), ("12", 45.0), ("14", 35.0), ("16", 25.0), ("18", 20.0), ("1/0", 285.0), ("1000 kcmil", 1055.0), ("2/0", 330.0), ("250 kcmil", 455.0), ("3/0", 385.0), ("300 kcmil", 500.0), ("350 kcmil", 570.0), ("4/0", 445.0), ("400 kcmil", 615.0), ("500 kcmil", 700.0), ("600 kcmil", 780.0), ("700 kcmil", 850.0), ("750 kcmil", 885.0)]),
	],
	ampacity_metric: &[
		(60, &[(1.5, 15.0), (2.5, 20.0), (4.0, 25.0), (6.0, 40.0), (10.0, 55.0), (16.0, 80.0), (25.0, 105.0), (35.0, 140.0), (50.0, 165.0), (70.0, 225.0), (95.0, 260.0), (120.0, 300.0), (150.0, 340.0), (185.0, 420.0), (240.0, 455.0), (300.0, 515.0), (400.0, 655.0), (500.0, 655.0)]),
		(75, &[(1.5, 15.0), (2.5, 20.0), (4.0, 25.0), (6.0, 40.0), (10.0, 65.0), (16.0, 95.0), (25.0, 125.0), (35.0, 170.0), (50.0, 195.0), (70.0, 265.0), (95.0, 310.0), (120.0, 360.0), (150.0, 405.0), (185.0, 505.0), (240.0, 545.0), (300.0, 620.0), (400.0, 785.0), (500.0, 785.0)]),
		(90, &[(1.5, 25.0), (2.5, 30.0), (4.0, 40.0), (6.0, 55.0), (10.0, 70.0), (16.0, 100.0), (25.0, 135.0), (35.0, 180.0), (50.0, 210.0), (70.0, 285.0), (95.0, 330.0), (120.0, 385.0), (150.0, 455.0), (185.0, 570.0), (240.0, 615.0), (300.0, 700.0), (400.0, 885.0), (500.0, 885.0)]),
		(105, &[(1.5, 25.0), (2.5, 35.0), (4.0, 45.0), (6.0, 60.0), (10.0, 80.0), (16.0, 120.0), (25.0, 160.0), (35.0, 210.0), (50.0, 245.0), (70.0, 330.0), (95.0, 385.0), (120.0, 445.0), (150.0, 455.0), (185.0, 570.0), (240.0, 615.0), (300.0, 700.0), (400.0, 885.0), (500.0, 885.0)]),
	],
	ampacity_citation: "ABYC E-11 Table VI-A",
	published_maximum: Some(PublishedMaximum { awg: "4/0", extension_citation: "NEC Table 310.17 (copper, single conductor in free air) — the same basis as ABYC's own table" }),
	ambient: &[(30.0, 1.0), (40.0, 0.91), (50.0, 0.82), (60.0, 0.71), (70.0, 0.58), (80.0, 0.41)],
	ambient_by_rating: &[
	],
	ambient_citation: "ABYC E-11 Table VI-B",
	grouping: &[(1.0, 1.0), (4.0, 0.8), (7.0, 0.7), (10.0, 0.5)],
	grouping_citation: "ABYC E-11 §11.6 (bundling)",
	grouping_counts_conductors: false,
	voltage_drop_critical: 3.0,
	voltage_drop_non_critical: 3.0,
	conductor_temp_c: Some(30.0),
	conductor_temp_citation: "ABYC E-11 §11.4 (K = 10.75 Ω·cmil/ft, copper at ≈30 °C)",
	resistivity_ohm_cmil_per_ft: None,
	continuous_factor: 1.25,
	continuous_citation: "ABYC E-11 §11.5 / NEC 210.19",
	methods: &[
		InstallationMethod { id: "standard", label: "Standard marine install", citation: "ABYC E-11 §11.6", factor: 1.0, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "conduit", label: "In conduit / enclosed", citation: "ABYC E-11 §11.6 (enclosed)", factor: 0.85, max_ampacity_column_c: None, ampacity: None },
	],
	default_method_id: "standard",
	default_temp_rating: 105,
	default_ambient_c: 30.0,
	dc_minimum_mm2: 1.0,
	dc_minimum_citation: "Reads as 16 AWG, the ABYC E-11 minimum (33 CFR 183.425)",
	minimum_conductor: Some(MinimumConductor { awg: "16", citation: "ABYC E-11: conductors at least 16 AWG (33 CFR 183.425)" }),
	termination_limit: None,
},
ElectricalStandard {
	id: "iec",
	label: "IEC 60364 family",
	short_label: "IEC",
	ampacity_awg: &[
		(60, &[("1", 110.0), ("2", 95.0), ("3", 85.0), ("4", 70.0), ("6", 55.0), ("8", 40.0), ("10", 30.0), ("12", 20.0), ("14", 15.0), ("16", 10.0), ("18", 5.0), ("1/0", 125.0), ("1000 kcmil", 455.0), ("2/0", 145.0), ("250 kcmil", 215.0), ("3/0", 165.0), ("300 kcmil", 240.0), ("350 kcmil", 260.0), ("4/0", 195.0), ("400 kcmil", 280.0), ("500 kcmil", 320.0), ("600 kcmil", 350.0), ("700 kcmil", 385.0), ("750 kcmil", 400.0)]),
		(75, &[("1", 130.0), ("2", 115.0), ("3", 100.0), ("4", 85.0), ("6", 65.0), ("8", 50.0), ("10", 35.0), ("12", 25.0), ("14", 20.0), ("16", 13.0), ("18", 7.0), ("1/0", 150.0), ("1000 kcmil", 545.0), ("2/0", 175.0), ("250 kcmil", 255.0), ("3/0", 200.0), ("300 kcmil", 285.0), ("350 kcmil", 310.0), ("4/0", 230.0), ("400 kcmil", 335.0), ("500 kcmil", 380.0), ("600 kcmil", 420.0), ("700 kcmil", 460.0), ("750 kcmil", 475.0)]),
		(90, &[("1", 145.0), ("2", 130.0), ("3", 115.0), ("4", 95.0), ("6", 75.0), ("8", 55.0), ("10", 40.0), ("12", 30.0), ("14", 25.0), ("16", 15.0), ("18", 10.0), ("1/0", 170.0), ("1000 kcmil", 615.0), ("2/0", 195.0), ("250 kcmil", 290.0), ("3/0", 225.0), ("300 kcmil", 320.0), ("350 kcmil", 350.0), ("4/0", 260.0), ("400 kcmil", 380.0), ("500 kcmil", 430.0), ("600 kcmil", 475.0), ("700 kcmil", 520.0), ("750 kcmil", 535.0)]),
		(105, &[("1", 170.0), ("2", 145.0), ("3", 125.0), ("4", 110.0), ("6", 85.0), ("8", 65.0), ("10", 45.0), ("12", 35.0), ("14", 28.0), ("16", 18.0), ("18", 12.0), ("1/0", 195.0), ("1000 kcmil", 710.0), ("2/0", 225.0), ("250 kcmil", 335.0), ("3/0", 260.0), ("300 kcmil", 370.0), ("350 kcmil", 405.0), ("4/0", 300.0), ("400 kcmil", 440.0), ("500 kcmil", 495.0), ("600 kcmil", 545.0), ("700 kcmil", 600.0), ("750 kcmil", 615.0)]),
	],
	ampacity_metric: &[
		(60, &[(0.5, 2.0), (0.75, 4.0), (1.0, 7.0), (1.5, 11.0), (2.5, 16.0), (4.0, 21.0), (6.0, 27.0), (10.0, 38.0), (16.0, 52.0), (25.0, 68.0), (35.0, 85.0), (50.0, 102.0), (70.0, 131.0), (95.0, 159.0), (120.0, 184.0), (150.0, 211.0), (185.0, 238.0), (240.0, 280.0), (300.0, 323.0), (400.0, 377.0), (500.0, 438.0)]),
		(75, &[(0.5, 3.0), (0.75, 6.0), (1.0, 10.0), (1.5, 15.0), (2.5, 21.0), (4.0, 28.0), (6.0, 36.0), (10.0, 50.0), (16.0, 68.0), (25.0, 89.0), (35.0, 111.0), (50.0, 133.0), (70.0, 171.0), (95.0, 207.0), (120.0, 240.0), (150.0, 275.0), (185.0, 310.0), (240.0, 365.0), (300.0, 420.0), (400.0, 490.0), (500.0, 570.0)]),
		(90, &[(0.5, 4.0), (0.75, 7.0), (1.0, 12.0), (1.5, 18.0), (2.5, 25.0), (4.0, 34.0), (6.0, 43.0), (10.0, 60.0), (16.0, 82.0), (25.0, 107.0), (35.0, 133.0), (50.0, 160.0), (70.0, 205.0), (95.0, 248.0), (120.0, 288.0), (150.0, 330.0), (185.0, 372.0), (240.0, 438.0), (300.0, 504.0), (400.0, 588.0), (500.0, 684.0)]),
		(105, &[(0.5, 5.0), (0.75, 8.0), (1.0, 14.0), (1.5, 20.0), (2.5, 29.0), (4.0, 38.0), (6.0, 49.0), (10.0, 68.0), (16.0, 93.0), (25.0, 122.0), (35.0, 151.0), (50.0, 182.0), (70.0, 234.0), (95.0, 283.0), (120.0, 328.0), (150.0, 376.0), (185.0, 424.0), (240.0, 499.0), (300.0, 574.0), (400.0, 670.0), (500.0, 779.0)]),
	],
	ampacity_citation: "BS 7671 Table 4D1A",
	published_maximum: None,
	ambient: &[(25.0, 1.03), (30.0, 1.0), (35.0, 0.94), (40.0, 0.87), (45.0, 0.79), (50.0, 0.71), (55.0, 0.61), (60.0, 0.5)],
	ambient_by_rating: &[
	],
	ambient_citation: "BS 7671 Table 4B1",
	grouping: &[(1.0, 1.0), (2.0, 0.8), (3.0, 0.7), (4.0, 0.65), (5.0, 0.6), (6.0, 0.57), (7.0, 0.54), (8.0, 0.52), (9.0, 0.5), (10.0, 0.48)],
	grouping_citation: "BS 7671 Table 4C1",
	grouping_counts_conductors: false,
	voltage_drop_critical: 3.0,
	voltage_drop_non_critical: 3.0,
	conductor_temp_c: None,
	conductor_temp_citation: "BS 7671 Appendix 4 (mV/A/m quoted at the conductor operating temperature)",
	resistivity_ohm_cmil_per_ft: None,
	continuous_factor: 1.25,
	continuous_citation: "BS 7671 §523.7 / NEC 210.19",
	methods: &[
		InstallationMethod { id: "C", label: "Method C — clipped direct", citation: "BS 7671 Table 4A2 Method C", factor: 1.0, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "A1", label: "Method A1 — in conduit (insulated wall)", citation: "BS 7671 Table 4A2 Method A1", factor: 0.77, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "B1", label: "Method B1 — in conduit on wall", citation: "BS 7671 Table 4A2 Method B1", factor: 0.85, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "D", label: "Method D — buried in ground", citation: "BS 7671 Table 4A2 Method D", factor: 0.88, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "E", label: "Method E — multicore in free air", citation: "BS 7671 Table 4A2 Method E", factor: 1.1, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "F", label: "Method F — single-core in free air", citation: "BS 7671 Table 4A2 Method F", factor: 1.2, max_ampacity_column_c: None, ampacity: None },
	],
	default_method_id: "C",
	default_temp_rating: 90,
	default_ambient_c: 30.0,
	dc_minimum_mm2: 1.0,
	dc_minimum_citation: "BS 7671 Table 52.3: 1.0 mm² copper for power and lighting circuits",
	minimum_conductor: None,
	termination_limit: None,
},
ElectricalStandard {
	id: "nec",
	label: "NEC (US National Electrical Code)",
	short_label: "NEC",
	ampacity_awg: &[
		(60, &[("1", 110.0), ("2", 95.0), ("3", 85.0), ("4", 70.0), ("6", 55.0), ("8", 40.0), ("10", 30.0), ("12", 20.0), ("14", 15.0), ("1/0", 125.0), ("1000 kcmil", 455.0), ("2/0", 145.0), ("250 kcmil", 215.0), ("3/0", 165.0), ("300 kcmil", 240.0), ("350 kcmil", 260.0), ("4/0", 195.0), ("400 kcmil", 280.0), ("500 kcmil", 320.0), ("600 kcmil", 350.0), ("700 kcmil", 385.0), ("750 kcmil", 400.0)]),
		(75, &[("1", 130.0), ("2", 115.0), ("3", 100.0), ("4", 85.0), ("6", 65.0), ("8", 50.0), ("10", 35.0), ("12", 25.0), ("14", 20.0), ("1/0", 150.0), ("1000 kcmil", 545.0), ("2/0", 175.0), ("250 kcmil", 255.0), ("3/0", 200.0), ("300 kcmil", 285.0), ("350 kcmil", 310.0), ("4/0", 230.0), ("400 kcmil", 335.0), ("500 kcmil", 380.0), ("600 kcmil", 420.0), ("700 kcmil", 460.0), ("750 kcmil", 475.0)]),
		(90, &[("1", 145.0), ("2", 130.0), ("3", 115.0), ("4", 95.0), ("6", 75.0), ("8", 55.0), ("10", 40.0), ("12", 30.0), ("14", 25.0), ("16", 18.0), ("18", 14.0), ("1/0", 170.0), ("1000 kcmil", 615.0), ("2/0", 195.0), ("250 kcmil", 290.0), ("3/0", 225.0), ("300 kcmil", 320.0), ("350 kcmil", 350.0), ("4/0", 260.0), ("400 kcmil", 380.0), ("500 kcmil", 430.0), ("600 kcmil", 475.0), ("700 kcmil", 520.0), ("750 kcmil", 535.0)]),
		(105, &[("1", 145.0), ("2", 130.0), ("3", 115.0), ("4", 95.0), ("6", 75.0), ("8", 55.0), ("10", 40.0), ("12", 30.0), ("14", 25.0), ("16", 18.0), ("18", 14.0), ("1/0", 170.0), ("1000 kcmil", 615.0), ("2/0", 195.0), ("250 kcmil", 290.0), ("3/0", 225.0), ("300 kcmil", 320.0), ("350 kcmil", 350.0), ("4/0", 260.0), ("400 kcmil", 380.0), ("500 kcmil", 430.0), ("600 kcmil", 475.0), ("700 kcmil", 520.0), ("750 kcmil", 535.0)]),
	],
	ampacity_metric: &[
		(60, &[(2.5, 15.0), (4.0, 20.0), (6.0, 30.0), (10.0, 40.0), (16.0, 55.0), (25.0, 70.0), (35.0, 95.0), (50.0, 110.0), (70.0, 145.0), (95.0, 165.0), (120.0, 195.0), (150.0, 215.0), (185.0, 260.0), (240.0, 280.0), (300.0, 320.0), (400.0, 400.0), (500.0, 400.0)]),
		(75, &[(2.5, 20.0), (4.0, 25.0), (6.0, 35.0), (10.0, 50.0), (16.0, 65.0), (25.0, 85.0), (35.0, 115.0), (50.0, 130.0), (70.0, 175.0), (95.0, 200.0), (120.0, 230.0), (150.0, 255.0), (185.0, 310.0), (240.0, 335.0), (300.0, 380.0), (400.0, 475.0), (500.0, 475.0)]),
		(90, &[(1.0, 14.0), (1.5, 18.0), (2.5, 25.0), (4.0, 30.0), (6.0, 40.0), (10.0, 55.0), (16.0, 75.0), (25.0, 95.0), (35.0, 130.0), (50.0, 145.0), (70.0, 195.0), (95.0, 225.0), (120.0, 260.0), (150.0, 290.0), (185.0, 350.0), (240.0, 380.0), (300.0, 430.0), (400.0, 535.0), (500.0, 535.0)]),
		(105, &[(1.0, 14.0), (1.5, 18.0), (2.5, 25.0), (4.0, 30.0), (6.0, 40.0), (10.0, 55.0), (16.0, 75.0), (25.0, 95.0), (35.0, 130.0), (50.0, 145.0), (70.0, 195.0), (95.0, 225.0), (120.0, 260.0), (150.0, 290.0), (185.0, 350.0), (240.0, 380.0), (300.0, 430.0), (400.0, 535.0), (500.0, 535.0)]),
	],
	ampacity_citation: "NEC Table 310.16",
	published_maximum: None,
	ambient: &[(10.0, 1.15), (15.0, 1.12), (20.0, 1.08), (25.0, 1.04), (30.0, 1.0), (35.0, 0.96), (40.0, 0.91), (45.0, 0.87), (50.0, 0.82), (55.0, 0.76), (60.0, 0.71), (65.0, 0.65), (70.0, 0.58), (75.0, 0.5), (80.0, 0.41), (85.0, 0.29)],
	ambient_by_rating: &[
		(60, &[(10.0, 1.29), (15.0, 1.22), (20.0, 1.15), (25.0, 1.08), (30.0, 1.0), (35.0, 0.91), (40.0, 0.82), (45.0, 0.71), (50.0, 0.58), (55.0, 0.41)]),
		(75, &[(10.0, 1.2), (15.0, 1.15), (20.0, 1.11), (25.0, 1.05), (30.0, 1.0), (35.0, 0.94), (40.0, 0.88), (45.0, 0.82), (50.0, 0.75), (55.0, 0.67), (60.0, 0.58), (65.0, 0.47), (70.0, 0.33)]),
		(90, &[(10.0, 1.15), (15.0, 1.12), (20.0, 1.08), (25.0, 1.04), (30.0, 1.0), (35.0, 0.96), (40.0, 0.91), (45.0, 0.87), (50.0, 0.82), (55.0, 0.76), (60.0, 0.71), (65.0, 0.65), (70.0, 0.58), (75.0, 0.5), (80.0, 0.41), (85.0, 0.29)]),
		(105, &[(10.0, 1.15), (15.0, 1.12), (20.0, 1.08), (25.0, 1.04), (30.0, 1.0), (35.0, 0.96), (40.0, 0.91), (45.0, 0.87), (50.0, 0.82), (55.0, 0.76), (60.0, 0.71), (65.0, 0.65), (70.0, 0.58), (75.0, 0.5), (80.0, 0.41), (85.0, 0.29)]),
	],
	ambient_citation: "NEC Table 310.15(B)(1)(1)",
	grouping: &[(1.0, 1.0), (4.0, 0.8), (7.0, 0.7), (10.0, 0.5), (21.0, 0.45), (31.0, 0.4), (41.0, 0.35)],
	grouping_citation: "NEC Table 310.15(C)(1)",
	grouping_counts_conductors: true,
	voltage_drop_critical: 3.0,
	voltage_drop_non_critical: 3.0,
	conductor_temp_c: Some(75.0),
	conductor_temp_citation: "NEC Chapter 9 Table 8 (stranded uncoated copper at 75 °C, K = 12.9 Ω·cmil/ft)",
	resistivity_ohm_cmil_per_ft: Some(12.9),
	continuous_factor: 1.25,
	continuous_citation: "NEC 210.19(A)(1) / 215.2(A)(1)",
	methods: &[
		InstallationMethod { id: "raceway", label: "Raceway, cable or buried (310.16)", citation: "NEC Table 310.16", factor: 1.0, max_ampacity_column_c: None, ampacity: None },
		InstallationMethod { id: "free-air", label: "Single conductors in free air (310.17)", citation: "NEC Table 310.17", factor: 1.0, max_ampacity_column_c: None, ampacity: Some(MethodAmpacity {
			awg: &[
		(60, &[("1", 165.0), ("2", 140.0), ("3", 120.0), ("4", 105.0), ("6", 80.0), ("8", 60.0), ("10", 40.0), ("12", 30.0), ("14", 25.0), ("1/0", 195.0), ("1000 kcmil", 780.0), ("2/0", 225.0), ("250 kcmil", 340.0), ("3/0", 260.0), ("300 kcmil", 375.0), ("350 kcmil", 420.0), ("4/0", 300.0), ("400 kcmil", 455.0), ("500 kcmil", 515.0), ("600 kcmil", 575.0), ("700 kcmil", 630.0), ("750 kcmil", 655.0)]),
		(75, &[("1", 195.0), ("2", 170.0), ("3", 145.0), ("4", 125.0), ("6", 95.0), ("8", 70.0), ("10", 50.0), ("12", 35.0), ("14", 30.0), ("1/0", 230.0), ("1000 kcmil", 935.0), ("2/0", 265.0), ("250 kcmil", 405.0), ("3/0", 310.0), ("300 kcmil", 445.0), ("350 kcmil", 505.0), ("4/0", 360.0), ("400 kcmil", 545.0), ("500 kcmil", 620.0), ("600 kcmil", 690.0), ("700 kcmil", 755.0), ("750 kcmil", 785.0)]),
		(90, &[("1", 220.0), ("2", 190.0), ("3", 165.0), ("4", 140.0), ("6", 105.0), ("8", 80.0), ("10", 55.0), ("12", 40.0), ("14", 35.0), ("16", 24.0), ("18", 18.0), ("1/0", 260.0), ("1000 kcmil", 1055.0), ("2/0", 300.0), ("250 kcmil", 455.0), ("3/0", 350.0), ("300 kcmil", 500.0), ("350 kcmil", 570.0), ("4/0", 405.0), ("400 kcmil", 615.0), ("500 kcmil", 700.0), ("600 kcmil", 780.0), ("700 kcmil", 850.0), ("750 kcmil", 885.0)]),
		(105, &[("1", 220.0), ("2", 190.0), ("3", 165.0), ("4", 140.0), ("6", 105.0), ("8", 80.0), ("10", 55.0), ("12", 40.0), ("14", 35.0), ("16", 24.0), ("18", 18.0), ("1/0", 260.0), ("1000 kcmil", 1055.0), ("2/0", 300.0), ("250 kcmil", 455.0), ("3/0", 350.0), ("300 kcmil", 500.0), ("350 kcmil", 570.0), ("4/0", 405.0), ("400 kcmil", 615.0), ("500 kcmil", 700.0), ("600 kcmil", 780.0), ("700 kcmil", 850.0), ("750 kcmil", 885.0)]),
	],
			metric: &[
		(60, &[(2.5, 25.0), (4.0, 30.0), (6.0, 40.0), (10.0, 60.0), (16.0, 80.0), (25.0, 105.0), (35.0, 140.0), (50.0, 165.0), (70.0, 225.0), (95.0, 260.0), (120.0, 300.0), (150.0, 340.0), (185.0, 420.0), (240.0, 455.0), (300.0, 515.0), (400.0, 655.0), (500.0, 655.0)]),
		(75, &[(2.5, 30.0), (4.0, 35.0), (6.0, 50.0), (10.0, 70.0), (16.0, 95.0), (25.0, 125.0), (35.0, 170.0), (50.0, 195.0), (70.0, 265.0), (95.0, 310.0), (120.0, 360.0), (150.0, 405.0), (185.0, 505.0), (240.0, 545.0), (300.0, 620.0), (400.0, 785.0), (500.0, 785.0)]),
		(90, &[(1.0, 18.0), (1.5, 24.0), (2.5, 35.0), (4.0, 40.0), (6.0, 55.0), (10.0, 80.0), (16.0, 105.0), (25.0, 140.0), (35.0, 190.0), (50.0, 220.0), (70.0, 300.0), (95.0, 350.0), (120.0, 405.0), (150.0, 455.0), (185.0, 570.0), (240.0, 615.0), (300.0, 700.0), (400.0, 885.0), (500.0, 885.0)]),
		(105, &[(1.0, 18.0), (1.5, 24.0), (2.5, 35.0), (4.0, 40.0), (6.0, 55.0), (10.0, 80.0), (16.0, 105.0), (25.0, 140.0), (35.0, 190.0), (50.0, 220.0), (70.0, 300.0), (95.0, 350.0), (120.0, 405.0), (150.0, 455.0), (185.0, 570.0), (240.0, 615.0), (300.0, 700.0), (400.0, 885.0), (500.0, 885.0)]),
	],
			citation: "NEC Table 310.17",
		}) },
		InstallationMethod { id: "nm-cable", label: "NM-B / UF-B cable (60 °C ampacity)", citation: "NEC 334.80 / 340.80", factor: 1.0, max_ampacity_column_c: Some(60), ampacity: None },
	],
	default_method_id: "raceway",
	default_temp_rating: 90,
	default_ambient_c: 30.0,
	dc_minimum_mm2: 0.82,
	dc_minimum_citation: "NEC Table 310.16: 18 AWG, the smallest conductor it rates",
	minimum_conductor: None,
	termination_limit: Some(TerminationLimit { citation: "NEC 110.14(C)(1)", threshold_amps: 100.0, low_column_c: 60, high_column_c: 75 }),
},
];
