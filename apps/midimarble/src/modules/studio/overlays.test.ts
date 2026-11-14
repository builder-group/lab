import { describe, expect, it } from 'vitest';
import { createHistory, createProject } from '@/modules/project';
import { getCommand, isCommandEnabled } from './commands';
import { menuLayout, isCommandLine } from './menu-bar';
import { DEFAULT_OVERLAYS, StudioCx, toggledOverlays } from './StudioCx';

describe('Overlays', () => {
	it('should start with what a beginner needs: the guide lines and the runs on, hitboxes off', () => {
		expect(DEFAULT_OVERLAYS).toEqual({ guideLines: true, runs: true, hitboxes: false });
		expect(new StudioCx().$overlays.get()).toEqual(DEFAULT_OVERLAYS);
	});

	it('should toggle each overlay on its own, through the same commands the View menu and ⌘K run', () => {
		const cx = new StudioCx();
		getCommand('view.showRuns').run(cx);
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: false, hitboxes: false });
		expect(getCommand('view.showRuns').isChecked?.(cx)).toBe(false);
		getCommand('view.showHitboxes').run(cx);
		expect(cx.$overlays.get().hitboxes).toBe(true);
		cx.toggleOverlay('runs');
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: true, hitboxes: true });
	});

	it('should offer Show Hitboxes in Film, the one overlay Film draws', () => {
		const cx = new StudioCx();
		cx.$history.set(createHistory(createProject({ title: 'Song' })));
		cx.$workspace.set('film');
		expect(isCommandEnabled(cx, getCommand('view.showHitboxes'))).toBe(true);
		expect(isCommandEnabled(cx, getCommand('view.showGuideLines'))).toBe(false);
	});

	it('should list the three in the View menu', () => {
		const view = menuLayout.find((section) => section.title === 'View')?.items.filter(isCommandLine).map((line) => line.command) ?? [];
		expect(view).toEqual(expect.arrayContaining(['view.showGuideLines', 'view.showRuns', 'view.showHitboxes']));
	});

	it("should hide the overlays that show and bring the same ones back, as Blender's Toggle Overlays", () => {
		sessionStorage.clear();
		const cx = new StudioCx();
		cx.toggleOverlay('runs');
		cx.toggleOverlay('hitboxes');
		cx.toggleOverlays();
		expect(cx.$overlays.get()).toEqual({ guideLines: false, runs: false, hitboxes: false });
		cx.toggleOverlays();
		expect(cx.$overlays.get()).toEqual({ guideLines: true, runs: false, hitboxes: true });
	});

	it("should toggle only a view's own overlays, so Film's button leaves Track's alone", () => {
		const all = ['guideLines', 'runs', 'hitboxes'] as const;
		const filmHidden = toggledOverlays({ guideLines: true, runs: true, hitboxes: true }, ['hitboxes'], null);
		expect(filmHidden.overlays).toEqual({ guideLines: true, runs: true, hitboxes: false });
		// Track's button then hides its three and brings back all three, Hitboxes too, as both hid them
		const trackHidden = toggledOverlays(filmHidden.overlays, all, filmHidden.hidden);
		expect(trackHidden.overlays).toEqual({ guideLines: false, runs: false, hitboxes: false });
		expect(toggledOverlays(trackHidden.overlays, all, trackHidden.hidden).overlays).toEqual({ guideLines: true, runs: true, hitboxes: true });
		// Film's button brings back only Hitboxes, and Track's the rest it hid
		const filmShown = toggledOverlays(trackHidden.overlays, ['hitboxes'], trackHidden.hidden);
		expect(filmShown.overlays).toEqual({ guideLines: false, runs: false, hitboxes: true });
		expect(filmShown.hidden).toEqual({ guideLines: true, runs: true });
	});

	it('should turn on what a view draws when nothing was hidden, even an overlay off by default', () => {
		const none = { guideLines: false, runs: false, hitboxes: false };
		expect(toggledOverlays(none, ['hitboxes'], null)).toEqual({ overlays: { ...none, hitboxes: true }, hidden: null });
		expect(toggledOverlays(none, ['guideLines', 'runs', 'hitboxes'], null).overlays).toEqual(DEFAULT_OVERLAYS);
	});
});
