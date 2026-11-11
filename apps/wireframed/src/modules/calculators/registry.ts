import React from 'react';

export interface CalculatorEntry {
	slug: string;
	title: string;
	description: string;
	page: React.ComponentType;
}

export const CALCULATORS: CalculatorEntry[] = [
	{
		slug: 'solar-array-sizer',
		title: 'Solar and MPPT calculator',
		description: 'Calculate your ideal solar panel array size and get matched MPPT charge controller recommendations.',
		page: React.lazy(() => import('./pages/SolarArrayPage').then((module) => ({ default: module.SolarArrayPage })))
	},
	{
		slug: 'inverter-sizer',
		title: 'Inverter size calculator',
		description: 'Work out what size inverter you need based on your appliance loads, with surge analysis and fuse recommendations.',
		page: React.lazy(() => import('./pages/InverterPage').then((module) => ({ default: module.InverterPage })))
	},
	{
		slug: 'battery-bank-builder',
		title: 'Battery bank calculator',
		description: 'Work out series and parallel wiring for your leisure batteries and the voltage, capacity and current limits of the bank.',
		page: React.lazy(() => import('./pages/BatteryBankPage').then((module) => ({ default: module.BatteryBankPage })))
	},
	{
		slug: 'dc-dc-charger-sizer',
		title: 'DC-DC charger calculator',
		description: 'Size your alternator-to-leisure battery DC-DC charger and estimate charge times while driving.',
		page: React.lazy(() => import('./pages/DcDcPage').then((module) => ({ default: module.DcDcPage })))
	},
	{
		slug: 'shore-power-calculator',
		title: 'Shore power charging calculator',
		description: 'Estimate how long it takes to charge your batteries from a campsite hookup or shore power connection.',
		page: React.lazy(() => import('./pages/ShoreChargePage').then((module) => ({ default: module.ShoreChargePage })))
	},
	{
		slug: 'energy-budget',
		title: 'Energy budget calculator',
		description: 'Calculate your daily power consumption in Ah and Wh and estimate days of battery autonomy.',
		page: React.lazy(() => import('./pages/EnergyBudgetPage').then((module) => ({ default: module.EnergyBudgetPage })))
	},
	{
		slug: 'wire-size',
		title: 'Wire size calculator',
		description: 'Find the correct cable size for any DC circuit with ampacity and voltage drop analysis.',
		page: React.lazy(() => import('./pages/WireSizePage').then((module) => ({ default: module.WireSizePage })))
	},
	{
		slug: 'fuse-size',
		title: 'Fuse size calculator',
		description: 'Determine the correct fuse rating for any appliance or cable. Covers blade, MIDI, MEGA and ANL fuses.',
		page: React.lazy(() => import('./pages/FuseSizePage').then((module) => ({ default: module.FuseSizePage })))
	},
	{
		slug: 'awg-mm2-converter',
		title: 'AWG to mm² converter',
		description: 'Convert between American Wire Gauge and metric mm² cable sizes with a full reference chart.',
		page: React.lazy(() => import('./pages/AwgConverterPage').then((module) => ({ default: module.AwgConverterPage })))
	},
	{
		slug: 'battery-soc',
		title: 'Battery state of charge chart',
		description: 'Look up state of charge from resting voltage for LiFePO4, AGM, gel and flooded batteries.',
		page: React.lazy(() => import('./pages/BatterySocPage').then((module) => ({ default: module.BatterySocPage })))
	}
];
