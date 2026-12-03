import { describe, expect, it } from 'vitest';
import { anyEmbed, knownEmbed } from './providers';

const PLAYER = 'http://127.0.0.1:5555';
const LOADED = { player: PLAYER, autoplay: false };
const ASKED = { player: PLAYER, autoplay: true };
const DIRECT = { player: null, autoplay: false };

describe('knownEmbed', () => {
	it('should play YouTube through the app’s player page, from every way a video is linked', () => {
		for (const url of [
			'https://www.youtube.com/watch?v=QEcGImetsBc',
			'https://youtu.be/QEcGImetsBc?si=abc',
			'https://m.youtube.com/watch?v=QEcGImetsBc',
			'https://www.youtube.com/embed/QEcGImetsBc'
		]) {
			expect(knownEmbed(url)?.frame(LOADED), url).toBe(`${PLAYER}/youtube?v=QEcGImetsBc`);
		}
		const started = knownEmbed('https://youtu.be/QEcGImetsBc?t=1m30s');
		expect(started?.frame(LOADED)).toBe(`${PLAYER}/youtube?v=QEcGImetsBc&t=90`);
		// A click that asked for it plays it at once
		expect(started?.frame(ASKED)).toBe(`${PLAYER}/youtube?v=QEcGImetsBc&t=90&play=1`);
		expect(started?.label).toBe('Embed YouTube video');
		expect(started?.isVideo).toBe(true);
		expect(started?.noun).toBe('video');
		// Without the player page the video plays in the browser
		expect(started?.frame(DIRECT)).toBeNull();
		expect(knownEmbed('https://www.youtube.com/shorts/QEcGImetsBc')?.ratio).toBe(9 / 16);
	});

	it('should frame Vimeo, Loom, Spotify, Google Maps and Figma directly, a video playing only when asked', () => {
		expect(knownEmbed('https://vimeo.com/22439234')?.frame(DIRECT)).toBe(
			'https://player.vimeo.com/video/22439234'
		);
		expect(knownEmbed('https://vimeo.com/22439234/abc123')?.frame(ASKED)).toBe(
			'https://player.vimeo.com/video/22439234?autoplay=1&h=abc123'
		);
		expect(knownEmbed('https://vimeo.com/22439234/abc123')?.frame(DIRECT)).toBe(
			'https://player.vimeo.com/video/22439234?h=abc123'
		);
		expect(knownEmbed('https://www.loom.com/share/0123abcd')?.frame(ASKED)).toBe(
			'https://www.loom.com/embed/0123abcd?autoplay=1'
		);
		const track = knownEmbed('https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC');
		expect(track?.noun).toBe('song');
		expect(track?.frame(DIRECT)).toBe(
			'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC'
		);
		expect(track?.height).toBe(152);
		expect(
			knownEmbed('https://www.google.com/maps/place/Kyoto+Station/@34.98,135.75,17z')?.frame(DIRECT)
		).toBe('https://www.google.com/maps?q=Kyoto%20Station&output=embed');
		expect(knownEmbed('https://www.google.com/maps/place/Kyoto+Station')?.noun).toBe('map');
		expect(knownEmbed('https://www.figma.com/design/abc/Tour')?.frame(DIRECT)).toBe(
			`https://www.figma.com/embed?embed_host=kioku&url=${encodeURIComponent('https://www.figma.com/design/abc/Tour')}`
		);
	});

	it('should know no other site, nor a link that names no video', () => {
		for (const url of [
			'https://example.com/watch?v=QEcGImetsBc',
			'https://www.youtube.com/@channel',
			'https://www.youtube.com/watch?v=%22%3E%3Cscript%3E',
			'https://vimeo.com/channels/staffpicks',
			'javascript:alert(1)'
		]) {
			expect(knownEmbed(url), url).toBeNull();
		}
	});
});

describe('anyEmbed', () => {
	it('should frame any https page as it is, and nothing else', () => {
		expect(anyEmbed('https://indify.co/widgets/live/weather/abc')?.frame(DIRECT)).toBe(
			'https://indify.co/widgets/live/weather/abc'
		);
		expect(anyEmbed('https://indify.co/widgets/x')?.id).toBe('web');
		expect(anyEmbed('http://example.com')).toBeNull();
		expect(anyEmbed('file:///etc/hosts')).toBeNull();
	});
});
