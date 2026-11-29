import { describe, expect, it } from 'vitest';
import { parseReviewPlace, reviewPlace } from './review-place';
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

	it('should show a review in a tab with its own history, kept while its file is missing', () => {
		// Prepare
		const review = reviewPlace({ kind: 'change', path: 'Notes/New.md' });
		const tabs = tabsOn('A.md');

		// Act
		tabs.open(review);
		tabs.keepExisting((path) => path === 'A.md');
		tabs.followRename('Notes', 'Ideas');

		// Assert
		expect(tabs.$path.get()).toBeNull();
		expect(tabs.$review.get()).toEqual({ kind: 'change', path: 'Ideas/New.md' });
		tabs.back();
		expect(tabs.$path.get()).toBe('A.md');
		expect(tabs.$review.get()).toBeNull();
	});

	it('should open reviews in one review tab after the page and go back to the page when it closes', () => {
		// Prepare
		const tabs = tabsOn('A.md', 'B.md', 'C.md');
		const first = reviewPlace({ kind: 'change', path: 'A.md' });
		const second = reviewPlace({ kind: 'change', path: 'C.md' });

		// Act
		tabs.openReview(first);
		tabs.selectAt(2);
		tabs.openReview(second);

		// Assert
		expect(paths(tabs)).toEqual(['A.md', second, 'B.md', 'C.md']);
		expect(tabs.$current.get().back).toEqual([first]);
		tabs.closeReview();
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'C.md']);
		expect(tabs.$path.get()).toBe('A.md');
		tabs.closeReview();
		expect(paths(tabs)).toEqual(['A.md', 'B.md', 'C.md']);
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
