import { describe, expect, it } from 'vitest';
import { parseReviewPlace, reviewPlace } from './review-place';
import { modeOf, settingsPlace, VERSIONS_PLACE } from './tab-mode';
import { parseTabs, TabsCx } from './TabsCx';

/** Tabs on `paths`, the first current */
function tabsOn(...paths: string[]): TabsCx {
	const tabs = new TabsCx('test');
	const [first, ...rest] = paths;
	if (first != null) {
		tabs.open(first);
	}
	for (const path of rest) {
		tabs.open(path, 'background-tab');
	}
	return tabs;
}

function paths(tabs: TabsCx): (string | null)[] {
	return tabs.$tabs.get().list.map((tab) => tab.path);
}

describe('TabsCx class', () => {
	it('should keep back and forward history per tab', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'Z.md');
		tabs.open('B.md');
		tabs.open('C.md');

		// Act
		tabs.back();
		tabs.back();

		// Assert
		expect(tabs.$path.get()).toBe('A.md');
		tabs.forward();
		expect(tabs.$path.get()).toBe('B.md');
		tabs.open('D.md');
		expect(tabs.$current.get().forward).toEqual([]);
		tabs.selectNext(1);
		expect(tabs.$path.get()).toBe('Z.md');
		expect(tabs.$current.get().back).toEqual([]);
	});

	it('should open background tabs at the end without leaving the current one', () => {
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'C.md']);
		expect(tabs.$path.get()).toBe('A.md');

		tabs.open('D.md', 'new-tab');
		expect(tabs.$path.get()).toBe('D.md');
	});

	it('should open an empty tab at the end and show it', () => {
		const tabs = tabsOn('A.md', 'B.md');

		tabs.openEmpty();

		expect(paths(tabs)).toEqual(['A.md', 'B.md', null]);
		expect(tabs.$current.get().path).toBeNull();
	});

	it('should select the tab to the right on closing the current one, else the one to the left', () => {
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		tabs.selectAt(1);

		tabs.close(tabs.$current.get().id);
		expect(tabs.$path.get()).toBe('C.md');
		tabs.close(tabs.$current.get().id);
		expect(tabs.$path.get()).toBe('A.md');
	});

	it('should leave one empty tab on closing the last, and reopen in its place', () => {
		const tabs = tabsOn('A.md');

		tabs.close(tabs.$current.get().id);
		expect(paths(tabs)).toEqual([null]);

		tabs.reopenClosed();
		expect(paths(tabs)).toEqual(['A.md']);
	});

	it('should reopen closed tabs where they were, the last closed first', () => {
		const tabs = tabsOn('A.md', 'B.md', 'C.md', 'D.md');
		tabs.closeToRight(tabs.$tabs.get().list[1]?.id ?? '');
		expect(paths(tabs)).toEqual(['A.md', 'B.md']);

		tabs.reopenClosed();
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'D.md']);
		tabs.reopenClosed();
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'C.md', 'D.md']);
		expect(tabs.$path.get()).toBe('C.md');
	});

	it('should close every other tab and select the one kept', () => {
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		tabs.closeOthers(tabs.$tabs.get().list[2]?.id ?? '');
		expect(paths(tabs)).toEqual(['C.md']);
		expect(tabs.$path.get()).toBe('C.md');
	});

	it('should duplicate a tab with its history, after it', () => {
		const tabs = tabsOn('A.md', 'Z.md');
		tabs.open('B.md');
		tabs.duplicate(tabs.$current.get().id);
		expect(paths(tabs)).toEqual(['B.md', 'B.md', 'Z.md']);
		expect(tabs.$current.get().back).toEqual(['A.md']);
		expect(tabs.$current.get().id).toBe(tabs.$tabs.get().list[1]?.id);
	});

	it('should move a tab to another place', () => {
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		tabs.move(tabs.$tabs.get().list[0]?.id ?? '', 2);
		expect(paths(tabs)).toEqual(['B.md', 'C.md', 'A.md']);
	});

	it('should follow a renamed page and its folder of subpages, history included', () => {
		const tabs = tabsOn('Trips/Lisbon.md', 'Trips.md');
		tabs.open('Notes.md');

		tabs.followRename('Trips.md', 'Travel.md');
		tabs.followRename('Trips', 'Travel');

		expect(paths(tabs)).toEqual(['Notes.md', 'Travel.md']);
		expect(tabs.$current.get().back).toEqual(['Travel/Lisbon.md']);
	});

	it('should close tabs on pages that are gone without offering them to reopen', () => {
		const tabs = tabsOn('A.md', 'B.md');
		tabs.open('C.md');

		tabs.keepExisting((path) => path !== 'C.md' && path !== 'A.md');

		expect(paths(tabs)).toEqual(['B.md']);
		tabs.reopenClosed();
		expect(paths(tabs)).toEqual(['B.md']);
	});

	it('should show reviews in one Versions tab after the current one, with its own history', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		const first = reviewPlace({ kind: 'change', path: 'Notes/New.md' });
		const second = reviewPlace({ kind: 'change', path: 'C.md' });

		// Act
		tabs.openReview(first);
		tabs.selectAt(2);
		tabs.openReview(second);
		tabs.keepExisting((path) => path !== 'Notes/New.md');
		tabs.followRename('Notes', 'Ideas');

		// Assert
		expect(paths(tabs)).toEqual(['A.md', second, 'B.md', 'C.md']);
		expect(tabs.$mode.get()).toBe('versions');
		expect(tabs.$path.get()).toBeNull();
		tabs.back();
		expect(tabs.$review.get()).toEqual({ kind: 'change', path: 'Ideas/New.md' });
	});

	it('should switch the mode with the current tab and keep one tab per mode', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'B.md');

		// Act
		tabs.openMode('versions');
		tabs.selectAt(0);
		tabs.openSettings('sync');
		// Selecting a tab switches the mode without closing the one left
		tabs.selectAt(2);
		tabs.openMode('versions');

		// Assert
		expect(tabs.$tabs.get().list.map((tab) => modeOf(tab.path))).toEqual([
			'home',
			'settings',
			'versions',
			'home'
		]);
		expect(tabs.$mode.get()).toBe('versions');
		tabs.selectAt(1);
		expect(tabs.$settingsSection.get()).toBe('sync');
		tabs.duplicate(tabs.$current.get().id);
		expect(paths(tabs)).toHaveLength(4);
	});

	it('should go back to the Home tab current last and close the mode’s tab', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		tabs.selectAt(1);
		tabs.openMode('settings');
		tabs.selectAt(-1);
		tabs.openMode('versions');

		// Act
		tabs.goHome();

		// Assert
		expect(paths(tabs)).toEqual(['A.md', 'B.md', settingsPlace('preferences'), 'C.md']);
		expect(tabs.$path.get()).toBe('C.md');
		tabs.selectAt(2);
		tabs.goHome();
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'C.md']);
		expect(tabs.$path.get()).toBe('C.md');
	});

	it('should close the mode left for another, as going Home does', () => {
		const tabs = tabsOn('A.md');
		tabs.openSettings('sync');

		tabs.openMode('versions');

		expect(paths(tabs)).toEqual(['A.md', VERSIONS_PLACE]);
		expect(tabs.$mode.get()).toBe('versions');
	});

	it('should leave an empty tab going Home when no page tab is left', () => {
		const tabs = tabsOn('A.md');
		tabs.openMode('versions');
		tabs.close(tabs.$tabs.get().list[0]?.id ?? '');

		tabs.goHome();

		expect(paths(tabs)).toEqual([null]);
		expect(tabs.$mode.get()).toBe('home');
	});

	it('should open a mode on what it showed last, and its tab again where it was closed', () => {
		// Prepare
		const tabs = tabsOn('A.md');
		tabs.openSettings('sync');
		tabs.close(tabs.$current.get().id);

		// Act
		tabs.openMode('settings');

		// Assert
		expect(tabs.$settingsSection.get()).toBe('sync');
		tabs.close(tabs.$current.get().id);
		expect(tabs.$path.get()).toBe('A.md');
		tabs.reopenClosed();
		expect(tabs.$settingsSection.get()).toBe('sync');
	});

	it('should open a page from a mode in the Home tab current last', () => {
		const tabs = tabsOn('A.md', 'B.md');
		tabs.openReview(reviewPlace({ kind: 'change', path: 'A.md' }));

		tabs.open('C.md');

		expect(paths(tabs)).toEqual(['C.md', reviewPlace({ kind: 'change', path: 'A.md' }), 'B.md']);
		expect(tabs.$mode.get()).toBe('home');
	});

	it('should show Versions without a review once its change is gone', () => {
		const tabs = tabsOn('A.md');
		tabs.openReview(reviewPlace({ kind: 'change', path: 'A.md' }));

		tabs.clearReview();

		expect(tabs.$review.get()).toBeNull();
		expect(tabs.$mode.get()).toBe('versions');
	});
});

describe('parseReviewPlace function', () => {
	it('should read back a review place and nothing else', () => {
		const target = { kind: 'version', id: 'abc', path: null, message: 'Edit A' } as const;
		expect(parseReviewPlace(reviewPlace(target))).toEqual(target);
		expect(parseReviewPlace('Notes/A.md')).toBeNull();
		expect(parseReviewPlace('review:{"kind":"outside"}')).toBeNull();
	});
});

describe('parseTabs function', () => {
	it('should read saved tabs and skip entries that are not tabs', () => {
		const text = JSON.stringify({
			list: [
				{ id: 'a', path: 'A.md', back: [], forward: [] },
				{ id: 'b', path: 3 }
			],
			currentId: 'a'
		});
		expect(parseTabs(text)).toEqual({
			list: [{ id: 'a', path: 'A.md', back: [], forward: [] }],
			currentId: 'a'
		});
	});

	it('should return null for text that is not saved tabs', () => {
		expect(parseTabs('not json')).toBeNull();
		expect(parseTabs('{"list": 1}')).toBeNull();
		expect(parseTabs(null)).toBeNull();
	});
});
