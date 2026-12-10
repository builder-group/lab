import { describe, expect, it } from 'vitest';
import type { TPeekTarget } from './peek';
import { parseReviewPlace, reviewPlace } from './review-place';
import { modeOf, settingsPlace, VERSIONS_PLACE } from './tab-mode';
import { isSavedTabs, TabsCx } from './TabsCx';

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
		tabs.selectAt(1);
		expect(tabs.$path.get()).toBe('Z.md');
		expect(tabs.$current.get().back).toEqual([]);
	});

	it('should keep a page’s peek for Back and Forward, through renames, until it is closed or the page opened anew', () => {
		const peekOf = (path: string): TPeekTarget => ({ path, rows: [path], mode: 'side_peek' });
		const tabs = tabsOn('A.md');
		tabs.keepPeek(peekOf('Rows/One.md'));
		tabs.open('B.md');
		expect(tabs.keptPeek()).toBeNull();

		tabs.back();
		expect(tabs.keptPeek()).toEqual(peekOf('Rows/One.md'));
		tabs.followRename('A.md', 'Start.md');
		tabs.followRename('Rows', 'Books');
		expect(tabs.keptPeek()).toEqual(peekOf('Books/One.md'));

		// The page opened anew starts without it
		tabs.forward();
		tabs.open('Start.md');
		expect(tabs.keptPeek()).toBeNull();

		// Closed, it stays closed
		tabs.keepPeek(peekOf('Books/One.md'));
		tabs.keepPeek(null);
		tabs.open('B.md');
		tabs.back();
		expect(tabs.keptPeek()).toBeNull();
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

		tabs.keepExisting(
			(path) => path !== 'C.md' && path !== 'A.md',
			() => null
		);

		expect(paths(tabs)).toEqual(['B.md']);
		tabs.reopenClosed();
		expect(paths(tabs)).toEqual(['B.md']);
	});

	it('should show the parent of a page that is gone, else go back, as Notion’s tabs do, never leaving an empty tab', () => {
		// Prepare: a row of a database, and a page opened after another
		const tabs = tabsOn('Books/Dune.md', 'B.md');
		tabs.selectAt(1);
		tabs.open('C.md');
		const parentOf = (path: string): string | null => (path === 'Books/Dune.md' ? 'Books' : null);

		// Act
		tabs.keepExisting((path) => path !== 'Books/Dune.md' && path !== 'C.md', parentOf);

		// Assert
		expect(paths(tabs)).toEqual(['Books', 'B.md']);
		expect(tabs.$current.get().back).toEqual([]);
		// The only tab on a page without a parent or a history is left empty, as closing the last tab does
		const only = tabsOn('D.md');
		only.keepExisting((path) => path !== 'D.md', parentOf);
		expect(paths(only)).toEqual([null]);
	});

	it('should show reviews in one Versions tab after the current one, with its own history', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		const first = { kind: 'change', path: 'Notes/New.md' } as const;
		const second = { kind: 'change', path: 'C.md' } as const;

		// Act
		tabs.openReview(first);
		tabs.selectAt(2);
		tabs.openReview(second);
		tabs.keepExisting(
			(path) => path !== 'Notes/New.md',
			() => null
		);
		tabs.followRename('Notes', 'Ideas');

		// Assert
		expect(paths(tabs)).toEqual(['A.md', reviewPlace(second), 'B.md', 'C.md']);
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
			'pages',
			'settings',
			'versions',
			'pages'
		]);
		expect(tabs.$mode.get()).toBe('versions');
		tabs.selectAt(1);
		expect(tabs.$settingsSection.get()).toBe('sync');
		tabs.duplicate(tabs.$current.get().id);
		expect(paths(tabs)).toHaveLength(4);
	});

	it('should go back to the Pages tab current last and close the mode’s tab', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		tabs.selectAt(1);
		tabs.openMode('settings');
		tabs.selectAt(-1);
		tabs.openMode('versions');

		// Act
		tabs.showPages();

		// Assert
		expect(paths(tabs)).toEqual(['A.md', 'B.md', settingsPlace('workspace'), 'C.md']);
		expect(tabs.$path.get()).toBe('C.md');
		tabs.selectAt(2);
		tabs.showPages();
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'C.md']);
		expect(tabs.$path.get()).toBe('C.md');
	});

	it('should close the mode left for another, as going to Pages does', () => {
		const tabs = tabsOn('A.md');
		tabs.openSettings('sync');

		tabs.openMode('versions');

		expect(paths(tabs)).toEqual(['A.md', VERSIONS_PLACE]);
		expect(tabs.$mode.get()).toBe('versions');
	});

	it('should leave an empty tab going to Pages when no page tab is left', () => {
		const tabs = tabsOn('A.md');
		tabs.openMode('versions');
		tabs.close(tabs.$tabs.get().list[0]?.id ?? '');

		tabs.showPages();

		expect(paths(tabs)).toEqual([null]);
		expect(tabs.$mode.get()).toBe('pages');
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

	it('should open a page from a mode in the Pages tab current last', () => {
		const tabs = tabsOn('A.md', 'B.md');
		tabs.openReview({ kind: 'change', path: 'A.md' });

		tabs.open('C.md');

		expect(paths(tabs)).toEqual(['C.md', reviewPlace({ kind: 'change', path: 'A.md' }), 'B.md']);
		expect(tabs.$mode.get()).toBe('pages');
	});

	it('should show Versions without a review once its change is gone', () => {
		const tabs = tabsOn('A.md');
		tabs.openReview({ kind: 'change', path: 'A.md' });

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

describe('isSavedTabs function', () => {
	it('should accept saved tabs', () => {
		expect(
			isSavedTabs({ list: [{ id: 'a', path: 'A.md', back: [], forward: [] }], currentId: 'a' })
		).toBe(true);
	});

	it('should reject a value that is not saved tabs, or holds an entry that is not a tab', () => {
		expect(isSavedTabs({ list: 1, currentId: 'a' })).toBe(false);
		expect(isSavedTabs({ list: [{ id: 'b', path: 3 }], currentId: 'b' })).toBe(false);
		expect(isSavedTabs(null)).toBe(false);
	});
});
