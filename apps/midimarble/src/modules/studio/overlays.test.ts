import { describe, expect, it } from 'vitest';
import { createHistory, createProject } from '@/modules/project';
import { getCommand, isCommandEnabled } from './commands';
import { menuLayout, isCommandLine } from './menu-bar';
import { DEFAULT_OVERLAYS, StudioCx, toggledOverlays, type TOverlays } from './StudioCx';

// The overlays each view's Overlays button toggles, as `TrackCanvas` and `FilmShadingSwitch` pass them
const TRACK_OVERLAYS: readonly (keyof TOverlays)[] = ['guideLines', 'runs', 'hitboxes'];
const FILM_OVERLAYS: readonly (keyof TOverlays)[] = ['selection', 'hitboxes'];

describe('Overlays', () => {
	it("should start with what a beginner needs: the guide lines, the runs and Film's selection on, hitboxes off", () => {
		expect(DEFAULT_OVERLAYS).toEqual({ guideLines: true, runs: true, hitboxes: false, selection: true });
		expect(new StudioCx().$overlays.get()).toEqual(DEFAULT_OVERLAYS);
	});

	it('should toggle each overlay on its own, through the same commands the View menu and ⌘K run', () => {
		const cx = new StudioCx();
		getCommand('view.showRuns').run(cx);
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: false, hitboxes: false, selection: true });
		expect(getCommand('view.showRuns').isChecked?.(cx)).toBe(false);
		getCommand('view.showHitboxes').run(cx);
		expect(cx.$overlays.get().hitboxes).toBe(true);
		getCommand('view.showSelection').run(cx);
		expect(cx.$overlays.get().selection).toBe(false);
		expect(getCommand('view.showSelection').isChecked?.(cx)).toBe(false);
		cx.toggleOverlay('runs');
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: true, hitboxes: true, selection: false });
	});

	it('should offer Show Selection and Show Hitboxes in Film, the overlays Film draws, and Show Selection only there', () => {
		const cx = new StudioCx();
		cx.$history.set(createHistory(createProject({ title: 'Song' })));
		cx.$workspace.set('film');
		expect(isCommandEnabled(cx, getCommand('view.showSelection'))).toBe(true);
		expect(isCommandEnabled(cx, getCommand('view.showHitboxes'))).toBe(true);
		expect(isCommandEnabled(cx, getCommand('view.showGuideLines'))).toBe(false);
		cx.$workspace.set('track');
		expect(isCommandEnabled(cx, getCommand('view.showSelection'))).toBe(false);
	});

	it('should list the four in the View menu', () => {
		const view = menuLayout.find((section) => section.title === 'View')?.items.filter(isCommandLine).map((line) => line.command) ?? [];
		expect(view).toEqual(expect.arrayContaining(['view.showGuideLines', 'view.showRuns', 'view.showSelection', 'view.showHitboxes']));
	});

	it("should hide the overlays that show and bring the same ones back, as Blender's Toggle Overlays", () => {
		sessionStorage.clear();
		const cx = new StudioCx();
		cx.toggleOverlay('runs');
		cx.toggleOverlay('hitboxes');
		cx.toggleOverlays();
		expect(cx.$overlays.get()).toEqual({ guideLines: false, runs: false, hitboxes: false, selection: true });
		cx.toggleOverlays();
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: false, hitboxes: true, selection: true });
	});

	it("should hide and bring back Film's Selection and Hitboxes together, leaving Track's overlays as they are", () => {
		sessionStorage.clear();
		const cx = new StudioCx();
		cx.toggleOverlay('hitboxes');
		cx.toggleOverlay('runs');
		cx.toggleOverlays(FILM_OVERLAYS);
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: false, hitboxes: false, selection: false });
		cx.toggleOverlays(FILM_OVERLAYS);
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: false, hitboxes: true, selection: true });
		// Track's toggle never touches Film's selection outlines
		cx.toggleOverlays(TRACK_OVERLAYS);
		expect(cx.$overlays.get()).toEqual({ guideLines: false, runs: false, hitboxes: false, selection: true });
	});

	it("should toggle only a view's own overlays, so Film's button leaves Track's alone", () => {
		const filmHidden = toggledOverlays({ guideLines: true, runs: true, hitboxes: true, selection: true }, FILM_OVERLAYS, null);
		expect(filmHidden.overlays).toEqual({ guideLines: true, runs: true, hitboxes: false, selection: false });
		// Track's button then hides its three and brings back all three, Hitboxes too, as both hid them
		const trackHidden = toggledOverlays(filmHidden.overlays, TRACK_OVERLAYS, filmHidden.hidden);
		expect(trackHidden.overlays).toEqual({ guideLines: false, runs: false, hitboxes: false, selection: false });
		expect(toggledOverlays(trackHidden.overlays, TRACK_OVERLAYS, trackHidden.hidden).overlays).toEqual({ guideLines: true, runs: true, hitboxes: true, selection: false });
		// Film's button brings back Selection and Hitboxes, and Track's the rest it hid
		const filmShown = toggledOverlays(trackHidden.overlays, FILM_OVERLAYS, trackHidden.hidden);
		expect(filmShown.overlays).toEqual({ guideLines: false, runs: false, hitboxes: true, selection: true });
		expect(filmShown.hidden).toEqual({ guideLines: true, runs: true });
	});

	it('should turn on what a view draws when nothing was hidden: its defaults, else all of them', () => {
		const none = { guideLines: false, runs: false, hitboxes: false, selection: false };
		expect(toggledOverlays(none, ['hitboxes'], null)).toEqual({ overlays: { ...none, hitboxes: true }, hidden: null });
		expect(toggledOverlays(none, FILM_OVERLAYS, null).overlays).toEqual({ ...none, selection: true });
		expect(toggledOverlays(none, TRACK_OVERLAYS, null).overlays).toEqual({ ...none, guideLines: true, runs: true });
	});
});
