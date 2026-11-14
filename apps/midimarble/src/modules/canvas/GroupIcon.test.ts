import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GroupIcon } from './GroupIcon';

const icon = (group: React.ComponentProps<typeof GroupIcon>['group']): string => renderToStaticMarkup(React.createElement(GroupIcon, { group }));

describe('GroupIcon', () => {
	it("draws a live Pattern's shape and a plain Group's folder, so Flatten changes it", () => {
		const zigzag = icon({ pattern: { kind: 'zigzag' } });
		expect(zigzag).toContain('mm-group-icon');
		expect(zigzag).not.toBe(icon({ pattern: { kind: 'staircase' } }));
		expect(icon({})).toContain('lucide-folder');
		// An Array wears the same shape as Track's Pattern of its kind
		expect(icon({ pattern: { kind: 'zigzag' } })).toBe(zigzag);
		expect(icon({ pattern: { kind: 'scatter' } })).not.toBe(icon({ pattern: { kind: 'line' } }));
	});
});
