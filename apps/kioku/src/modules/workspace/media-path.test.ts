import { describe, expect, it } from 'vitest';
import { assetFolder, imagePath, relativeImagePath } from './media-path';

describe('imagePath function', () => {
	it('should resolve a percent-encoded path next to the page', () => {
		expect(imagePath('Trips/Kyoto.md', 'Kyoto/photo%201%20%26%20more.png')).toBe(
			'Trips/Kyoto/photo 1 & more.png'
		);
		expect(imagePath('Home.md', './img.png?v=2')).toBe('img.png');
	});

	it('should resolve parent folders inside the workspace only', () => {
		expect(imagePath('A/B/Page.md', '../../Files/x.jpg')).toBe('Files/x.jpg');
		expect(imagePath('A/Page.md', '../../x.jpg')).toBeNull();
		expect(imagePath('Page.md', 'a%2F..%2F..%2Fx.png')).toBeNull();
	});

	it('should name uploaded images so they resolve back to their file', () => {
		expect(assetFolder('Trips/Kyoto.md')).toBe('Trips/Kyoto');
		expect(assetFolder('Books/database.yaml')).toBe('Books');
		const page = relativeImagePath('Trips/Kyoto.md', 'Trips/Kyoto/100% fun.png');
		expect(page).toBe('Kyoto/100%25 fun.png');
		expect(imagePath('Trips/Kyoto.md', page)).toBe('Trips/Kyoto/100% fun.png');
		expect(relativeImagePath('Books/database.yaml', 'Books/cover.jpg')).toBe('cover.jpg');
		expect(relativeImagePath('Home.md', 'Home/icon.svg')).toBe('Home/icon.svg');
	});

	it('should leave web, data and absolute URLs alone', () => {
		expect(imagePath('Page.md', 'https://example.com/x.png')).toBeNull();
		expect(imagePath('Page.md', 'data:image/png;base64,AAAA')).toBeNull();
		expect(imagePath('Page.md', '/etc/x.png')).toBeNull();
	});
});
