// @vitest-environment happy-dom
import { DOMSerializer } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { isOpenable, safeHref } from './href';
import { markType, schema } from './schema';

describe('link addresses', () => {
	it('should open only web, email and phone links outside the app', () => {
		expect(isOpenable('https://example.com')).toBe(true);
		expect(isOpenable('MAILTO:me@example.com')).toBe(true);
		expect(isOpenable('tel:+123')).toBe(true);
		expect(isOpenable('javascript:alert(1)')).toBe(false);
		expect(isOpenable('file:///etc/passwd')).toBe(false);
	});

	it('should give a link an address only when it opens a web page, mail, a call or a file beside the page', () => {
		expect(safeHref('https://example.com/a?b=c')).toBe('https://example.com/a?b=c');
		expect(safeHref(' mailto:me@example.com ')).toBe('mailto:me@example.com');
		expect(safeHref('Files/report.pdf')).toBe('Files/report.pdf');
		for (const url of [
			'javascript:alert(1)',
			' JavaScript:alert(1)',
			'java\tscript:alert(1)',
			'data:text/html,<script>alert(1)</script>',
			'file:///etc/passwd',
			'kioku-file:Files/a.png',
			'vbscript:msgbox(1)'
		]) {
			expect(safeHref(url), url).toBeNull();
		}
	});

	it('should draw a link mark whose address would run a script without the address', () => {
		const drawn = (url: string): HTMLAnchorElement => {
			const text = schema.text('Click', [markType('link').create({ url })]);
			const fragment = DOMSerializer.fromSchema(schema).serializeFragment(
				schema.nodes['line']?.create(null, text).content ?? text.mark([]).content
			);
			const link = fragment.querySelector('a');
			if (link == null) {
				throw new Error('The link mark drew no link');
			}
			return link;
		};
		expect(drawn('https://example.com').getAttribute('href')).toBe('https://example.com');
		expect(drawn('javascript:alert(1)').hasAttribute('href')).toBe(false);
	});
});
