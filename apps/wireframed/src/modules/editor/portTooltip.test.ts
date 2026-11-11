import { describe, expect, it } from 'vitest';
import { portTooltipText } from './portTooltip';

const port = (type: string, custom?: { id: string; name: string; color: string }) => (custom ? { type, custom } : { type });

describe('port tooltips', () => {
	it('says what a port connects to', () => {
		expect(portTooltipText('x', port('DC+'), [port('DC+')])).toBe('Connect to other DC positive ports');
		expect(portTooltipText('x', port('PV-'), [port('PV-')])).toBe('Connect to other Solar negative ports');
		expect(portTooltipText('x', port('OPEN', { id: 'a', name: 'A', color: '#000000' }), [])).toBe('Connect to other compatible ports');
	});

	it('names the leg of a split or three-phase supply', () => {
		expect(portTooltipText('x', port('L1'), [port('L1'), port('L2')])).toContain('Hot leg 1');
		expect(portTooltipText('x', port('L2'), [port('L1'), port('L2')])).toContain('Hot leg 2');
		expect(portTooltipText('x', port('L3'), [port('L1'), port('L2'), port('L3')])).toContain('Line 3 (L3)');
	});

	it('calls a chassis point what it is', () => {
		expect(portTooltipText('chassis-ground-point', port('GND'), [port('GND')])).toBe('Connect to other chassis ground ports');
		expect(portTooltipText('x', port('GND'), [port('GND')])).toBe('Connect to other ground ports');
	});
});
