import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
	it('should keep a text size beside a text colour', () => {
		expect(cn('text-ui text-ink-2')).toBe('text-ui text-ink-2');
		expect(cn('text-micro', 'text-ink-3')).toBe('text-micro text-ink-3');
	});

	it('should let a later text size replace an earlier one', () => {
		expect(cn('text-ui', 'text-body')).toBe('text-body');
	});

	it('should let a later text colour replace an earlier one', () => {
		expect(cn('text-ink-2', 'text-ink')).toBe('text-ink');
	});
});
