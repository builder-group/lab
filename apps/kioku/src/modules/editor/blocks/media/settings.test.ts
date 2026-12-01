import { describe, expect, it } from 'vitest';
import { readSettings, writeSettings } from './settings';

const ORDER = ['url', 'title', 'description', 'image', 'icon', 'caption'];

describe('settings', () => {
	it('should read a fence’s keys, and none from YAML that isn’t a map', () => {
		expect(readSettings('url: https://example.com\ntitle: "A: b"\nheight: 400\n')).toEqual({
			url: 'https://example.com',
			title: 'A: b',
			height: 400
		});
		expect(readSettings('- a\n- b\n')).toEqual({});
		expect(readSettings('url: [unclosed\n')).toEqual({});
		expect(readSettings('')).toEqual({});
	});

	it('should write new keys in order, before keys Kioku doesn’t know, and keep comments', () => {
		const written = writeSettings(
			'url: https://example.com # the site\nmine: kept\n',
			{
				title: 'Tide tables: a guide',
				caption: 'Read on Sunday'
			},
			ORDER
		);
		expect(written).toBe(
			'url: https://example.com # the site\ntitle: "Tide tables: a guide"\ncaption: Read on Sunday\nmine: kept\n'
		);
		expect(writeSettings(written, { caption: '' }, ORDER)).toBe(
			'url: https://example.com # the site\ntitle: "Tide tables: a guide"\nmine: kept\n'
		);
		expect(writeSettings('', { url: 'https://example.com' }, ORDER)).toBe(
			'url: https://example.com\n'
		);
	});
});
