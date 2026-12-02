import { describe, expect, it } from 'vitest';
import type { SyncStatus } from '@/environment';
import type { TSyncState } from '../../workspace';
import { syncView } from './sync-view';

const STATUS: SyncStatus = {
	remote: 'git@github.com:me/notes.git',
	ahead: 0,
	behind: 0,
	branch: 'main',
	isDefaultBranch: true
};
const NOW = 1_800_000_000_000;

function view(state: TSyncState, status: Partial<SyncStatus> = {}) {
	return syncView(state, { ...STATUS, ...status }, null, NOW, (path) =>
		(path.split('/').pop() ?? path).replace(/\.md$/, '')
	);
}

describe('syncView', () => {
	it('should say nothing about syncing without a backup', () => {
		expect(view({ kind: 'idle' }, { remote: null })).toBeNull();
	});

	it('should show a finished sync as backed up and a running one as syncing', () => {
		expect(view({ kind: 'synced', pulled: false, at: NOW })?.tone).toBe('synced');
		expect(view({ kind: 'syncing' })?.tone).toBe('syncing');
	});

	it('should try again on its own while offline, without needing the person', () => {
		const offline = view({ kind: 'offline', message: 'No network', at: NOW });
		expect(offline?.tone).toBe('offline');
		expect(offline?.need).toBeNull();
	});

	it('should need the person for conflicts, unsaved edits, outside changes, sign-in and failures', () => {
		const states: TSyncState[] = [
			{ kind: 'conflict', files: 2, at: NOW },
			{ kind: 'unsaved', paths: ['Plan.md'], at: NOW },
			{ kind: 'review', paths: ['Plan.md'], at: NOW },
			{ kind: 'signIn', message: 'Sign in', at: NOW },
			{ kind: 'failed', message: 'Too large', at: NOW }
		];
		const needs = states.map((state) => view(state));
		expect(needs.map((v) => v?.tone)).toEqual(['needs', 'needs', 'needs', 'needs', 'needs']);
		expect(needs.map((v) => v?.need)).toEqual([
			'conflict',
			'unsaved',
			'review',
			'signIn',
			'failed'
		]);
		expect(needs.every((v) => v?.action != null)).toBe(true);
	});
});
