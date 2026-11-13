import { describe, expect, it } from 'vitest';
import { checkFilmRange, rangeFileName, rangeFrameCount, snapFilmRange } from './film-range';

describe('checkFilmRange function', () => {
	it('should take a stretch inside the film, and the whole film as no stretch', () => {
		expect(checkFilmRange({ from: 12, to: 16 }, 30)).toEqual([true, undefined, { from: 12, to: 16 }]);
		expect(checkFilmRange({}, 30)[2]).toBeNull();
		expect(checkFilmRange({ from: 0, to: 30 }, 30)[2]).toBeNull();
		// One side alone runs to the film's start or end
		expect(checkFilmRange({ from: 20 }, 30)[2]).toEqual({ from: 20, to: 30 });
		expect(checkFilmRange({ to: 5 }, 30)[2]).toEqual({ from: 0, to: 5 });
	});

	it('should hold a to rounded just past the end to the end', () => {
		expect(checkFilmRange({ from: 10, to: 30.04 }, 30)[2]).toEqual({ from: 10, to: 30 });
	});

	it('should say why a stretch outside the film, backward or too short is refused', () => {
		expect(checkFilmRange({ from: -1, to: 2 }, 30)[1]?.message).toContain('before the film starts');
		expect(checkFilmRange({ from: 31, to: 32 }, 30)[1]?.message).toContain("past the film's end");
		expect(checkFilmRange({ from: 10, to: 40 }, 30)[1]?.message).toContain('Use to: 30 or less');
		expect(checkFilmRange({ from: 5, to: 4 }, 30)[1]?.message).toContain('must come after');
		expect(checkFilmRange({ from: 5, to: 5.05 }, 30)[1]?.message).toContain('shorter than');
	});
});

describe('rangeFrameCount function', () => {
	it('should count the frames from the one showing from up to the one showing to', () => {
		expect(rangeFrameCount({ from: 12, to: 16 }, 30)).toBe(120);
		expect(rangeFrameCount({ from: 0.01, to: 0.02 }, 30)).toBe(1);
	});
});

describe('rangeFileName function', () => {
	it('should name a stretch so it never replaces the whole film, and name the whole film back', () => {
		expect(rangeFileName('Song.mp4', { from: 12, to: 16.5 })).toBe('Song 12-16.5s.mp4');
		expect(rangeFileName('Song 12-16.5s.mp4', { from: 2, to: 4 })).toBe('Song 2-4s.mp4');
		expect(rangeFileName('Song 12-16.5s.mp4', null)).toBe('Song.mp4');
	});
});

describe('snapFilmRange function', () => {
	it('should put a stretch on the frames the render takes, so its sound starts with its first frame', () => {
		expect(snapFilmRange({ from: 12.01, to: 16.01 }, 30)).toEqual({ from: 12, to: 16 });
		expect(snapFilmRange({ from: 12.02, to: 16 }, 30)?.from).toBeCloseTo(361 / 30);
		expect(snapFilmRange(null, 30)).toBeNull();
	});
});
