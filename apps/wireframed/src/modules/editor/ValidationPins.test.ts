import { describe, expect, it } from 'vitest';
import type { DiagramNode } from '@/modules/diagram';
import type { DiagramIssue } from '@/modules/engine';
import { pinsFor } from './ValidationPins';

const node = (id: string): DiagramNode => ({ id, componentId: 'x', type: 'component', label: id, brand: 'generic', hasModels: false, shape: null, x: 0, y: 0, width: 10, height: 10, ports: [], data: {} });

const issue = (id: string, overrides: Partial<DiagramIssue>): DiagramIssue => ({
	id,
	ruleId: 'R-01',
	instanceKey: id,
	severity: 'review',
	category: 'c',
	title: id,
	message: '',
	explanation: '',
	relatedNodeIds: [],
	relatedWireIds: [],
	dismissed: false,
	...overrides
});

describe('validation pins', () => {
	it('gathers issues on the first part they name, under the worst severity', () => {
		const pins = pinsFor([issue('a', { relatedNodeIds: ['n1', 'n2'] }), issue('b', { relatedNodeIds: ['n1'], severity: 'safety' }), issue('c', { relatedNodeIds: ['n2'], severity: 'info' })], [node('n1'), node('n2')]);
		expect(pins.get('n1')?.issues.map((found) => found.id)).toEqual(['a', 'b']);
		expect(pins.get('n1')?.severity).toBe('safety');
		expect(pins.get('n2')?.severity).toBe('info');
	});

	it('pins nothing for a dismissed issue, one on a cable alone, or a part that has gone', () => {
		const pins = pinsFor([issue('a', { relatedNodeIds: ['n1'], dismissed: true }), issue('b', { relatedWireIds: ['w1'] }), issue('c', { relatedNodeIds: ['gone'] })], [node('n1')]);
		expect(pins.size).toBe(0);
	});
});
