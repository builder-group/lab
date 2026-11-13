import { describe, expect, it } from 'vitest';
import { diagramBounds } from './routing';
import { EMPTY_DOC, type DiagramDoc, type DiagramNode } from './types';

const part = (id: string, x: number, y: number): DiagramNode =>
	({
		id,
		type: 'battery',
		componentId: 'battery',
		label: id,
		x,
		y,
		width: 100,
		height: 100,
		ports: [{ id: 'p', label: 'P', type: 'DC+', side: 'top', offset: 0.5 }],
		data: {}
	}) as unknown as DiagramNode;

describe('diagramBounds', () => {
	it('includes wires routed outside the parts, so exports never cut them off', () => {
		const doc: DiagramDoc = {
			...EMPTY_DOC,
			nodes: [part('a', 0, 0), part('b', 300, 0)],
			wires: [
				{
					id: 'w',
					sourceNodeId: 'a',
					sourcePortId: 'p',
					targetNodeId: 'b',
					targetPortId: 'p',
					midpoints: [
						{ x: 50, y: -80 },
						{ x: 350, y: -80 }
					]
				}
			] as DiagramDoc['wires']
		};
		const bounds = diagramBounds(doc);
		expect(bounds?.y).toBeLessThanOrEqual(-80);
		expect(bounds?.width).toBe(400);
	});
});
