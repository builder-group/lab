import { describe, expect, it } from 'vitest';
import { isWebLink } from './web-link';

describe('isWebLink function', () => {
	it.each(['https://example.com/a?b=c#d', 'http://example.com', 'HTTPS://EXAMPLE.COM'])('should take %s', (url) => {
		expect(isWebLink(url)).toBe(true);
	});

	it.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'vbscript:x', 'tel:123', 'x-apple.systempreferences:a', 'ftp://example.com', 'https://', 'https://a b', 'https://a\nb', ' https://a', 'not a link', ''])(
		'should refuse %s',
		(url) => {
			expect(isWebLink(url)).toBe(false);
		}
	);
});
