import { describe, expect, it } from 'vitest';
import type { AgentEdit, FileChange, Version } from '@/environment';
import { agentHue, versionAuthors } from './authors';
import { changeTree } from './changes/change-tree';
import { findItem, reviewItems } from './review-items';

const AGENT: AgentEdit = {
	agent: 'Claude Code',
	outside: false,
	session: 's1',
	reasons: ['Clearer'],
	summary: null,
	written: 'a1',
	time: 0
};

const OUTSIDE: AgentEdit = {
	agent: 'Outside Kioku',
	outside: true,
	session: 'outside',
	reasons: [],
	summary: null,
	written: null,
	time: 0
};

const CHANGES: FileChange[] = [
	{
		path: 'Mine.md',
		state: 'modified',
		base: 'HEAD:Mine.md',
		id: 'm1',
		agents: [],
		hasYours: true,
		renamedFrom: null,
		baseTitle: null,
		renamedTo: null
	},
	{
		path: 'Gone.md',
		state: 'deleted',
		base: 'HEAD:Gone.md',
		id: null,
		agents: [OUTSIDE],
		hasYours: false,
		renamedFrom: null,
		baseTitle: null,
		renamedTo: null
	},
	{
		path: 'Areas/Health/Run.md',
		state: 'added',
		base: null,
		id: 'a1',
		agents: [AGENT],
		hasYours: false,
		renamedFrom: null,
		baseTitle: null,
		renamedTo: null
	},
	{
		path: 'Areas/Health/Sleep.md',
		state: 'modified',
		base: 'HEAD:Areas/Health/Sleep.md',
		id: 'a2',
		agents: [{ ...AGENT, written: 'a2' }],
		hasYours: true,
		renamedFrom: null,
		baseTitle: null,
		renamedTo: null
	}
];

describe('reviewItems function', () => {
	it('should list every change by path with who made it', () => {
		const items = reviewItems(CHANGES, 'Ada');

		expect(items.map((i) => i.path)).toEqual([
			'Areas/Health/Run.md',
			'Areas/Health/Sleep.md',
			'Gone.md',
			'Mine.md'
		]);
		const [run, sleep, gone, mine] = items;
		expect(run?.authors).toEqual([{ kind: 'agent', name: 'Claude Code', session: 's1' }]);
		// You typed before the agent wrote, so the file is the agent's last write and you are an author too
		expect(sleep?.authors.map((a) => a.kind)).toEqual(['agent', 'you']);
		// Deleted outside Kioku, credited as an agent's delete is
		expect(gone).toMatchObject({ after: null, authors: [{ kind: 'outside' }] });
		expect(mine).toMatchObject({ after: 'disk:Mine.md', before: 'HEAD:Mine.md' });
	});

	it('should list a rename once, under its new path and against the old text', () => {
		const items = reviewItems(
			[
				{
					path: 'Run.md',
					state: 'deleted',
					base: 'HEAD:Run.md',
					id: null,
					agents: [],
					hasYours: true,
					renamedFrom: null,
					baseTitle: null,
					renamedTo: 'Marathon.md'
				},
				{
					path: 'Marathon.md',
					state: 'added',
					base: 'HEAD:Run.md',
					id: 'r1',
					agents: [],
					hasYours: true,
					renamedFrom: 'Run.md',
					baseTitle: 'Run',
					renamedTo: null
				}
			],
			'Ada'
		);

		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			path: 'Marathon.md',
			from: 'Run.md',
			baseTitle: 'Run',
			status: 'renamed',
			before: 'HEAD:Run.md',
			after: 'disk:Marathon.md'
		});
	});

	it('should find an item by its review', () => {
		const items = reviewItems(CHANGES, 'Ada');

		expect(findItem(items, { kind: 'change', path: 'Mine.md' })?.path).toBe('Mine.md');
		expect(findItem(items, { kind: 'change', path: 'Gone.md' })?.path).toBe('Gone.md');
	});
});

describe('changeTree function', () => {
	it('should put folders first and join a folder holding only one folder', () => {
		const tree = changeTree(reviewItems(CHANGES, 'Ada'));

		expect(tree.map((n) => (n.kind === 'folder' ? n.name : n.item.path))).toEqual([
			'Areas/Health',
			'Gone.md',
			'Mine.md'
		]);
		const folder = tree[0];
		expect(folder?.kind === 'folder' ? folder.path : null).toBe('Areas/Health');
		expect(folder?.kind === 'folder' ? folder.children.length : 0).toBe(2);
	});
});

describe('authors', () => {
	it('should credit a version to its agents and outside Kioku first and to you when you saved it', () => {
		const version: Version = {
			id: 'v1',
			message: 'Edit A',
			author: 'Ada',
			time: 0,
			agents: ['Claude Code'],
			outside: [],
			files: [],
			fileCount: 0,
			pageCount: 0,
			added: 0,
			modified: 0,
			deleted: 0
		};

		expect(versionAuthors(version, 'Ada')).toEqual([
			{ kind: 'agent', name: 'Claude Code' },
			{ kind: 'you', name: 'Ada' }
		]);
		expect(versionAuthors({ ...version, agents: [] }, 'Kioku')).toEqual([
			{ kind: 'person', name: 'Ada' }
		]);
		expect(versionAuthors({ ...version, outside: ['A.md'] }, 'Ada')).toEqual([
			{ kind: 'agent', name: 'Claude Code' },
			{ kind: 'outside' },
			{ kind: 'you', name: 'Ada' }
		]);
		expect(agentHue('Claude Code')).toBe(agentHue('Claude Code'));
	});
});
