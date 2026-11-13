import type { DiagramNode } from '@/modules/diagram/types';
import { capabilitiesOf } from '@/modules/exports/schedules';

// The calculator a component's properties offer.

export interface CalculatorShortcut {
	slug: string;
	label: string;
	title: string;
}

export function calculatorShortcut(node: DiagramNode): CalculatorShortcut | null {
	const capabilities = capabilitiesOf(node) as ReturnType<typeof capabilitiesOf> & { isBattery?: boolean; isBusbar?: boolean };
	if (capabilities.isBattery || node.type === 'battery') return { slug: 'energy-budget', label: 'Work out a capacity', title: 'Energy budget calculator' };
	if (capabilities.isInverter || node.type === 'inverter' || node.type === 'inverter-charger') return { slug: 'inverter-sizer', label: 'Work out an inverter size', title: 'Inverter size calculator' };
	const isProtection = node.type === 'fuse' || node.type === 'mcb' || node.type === 'mcb-double' || node.type === 'rcd';
	if (isProtection || (capabilities.isDCFuseOrBreaker && !capabilities.isFuseBox && !capabilities.isBusbar)) return { slug: 'fuse-size', label: 'Work out a fuse rating', title: 'Fuse size calculator' };
	if (capabilities.isChargeController || node.type === 'solar') return { slug: 'solar-array-sizer', label: 'Work out an MPPT', title: 'Solar and MPPT calculator' };
	if (capabilities.isDCDCCharger || node.type === 'dcdc') return { slug: 'dc-dc-charger-sizer', label: 'Work out a charge rate', title: 'DC-DC charger calculator' };
	if (capabilities.isACDCCharger || node.type === 'charger') return { slug: 'shore-power-calculator', label: 'Estimate charge time', title: 'Shore power charging calculator' };
	return null;
}
