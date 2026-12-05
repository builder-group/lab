import React from 'react';
import { commands } from '@/environment';
import { isoDay } from '@/lib';
import { recentPagesIn } from '../../workspace';
import type { TGlimpseState } from './home-view';

/**
 * What Home shows of each of `workspaces`, read from their files as Home shows, so it is as fresh as the folders:
 * each with the pages visited last there on this device. `beforeRead` runs first, such as writing the open pages'
 * typing, so the open workspace reads as it shows.
 */
export function useGlimpses(
	workspaces: readonly string[],
	beforeRead?: () => Promise<void>
): Record<string, TGlimpseState> {
	const [glimpses, setGlimpses] = React.useState<Record<string, TGlimpseState>>({});
	const key = workspaces.join('\n');
	const beforeReadRef = React.useRef(beforeRead);
	React.useEffect(() => {
		let isCurrent = true;
		const read = async (): Promise<void> => {
			await beforeReadRef.current?.().catch(() => undefined);
			const today = isoDay(new Date());
			await Promise.all(
				key
					.split('\n')
					.filter(Boolean)
					.map(async (workspace) => {
						const pages = recentPagesIn(workspace).slice(0, PAGES_PER_WORKSPACE);
						const state: TGlimpseState = await commands
							.workspaceGlimpse(workspace, pages, today)
							.then((glimpse) => ({ status: 'ready' as const, glimpse }))
							.catch(() => ({ status: 'gone' as const }));
						if (isCurrent) {
							setGlimpses((current) => ({ ...current, [workspace]: state }));
						}
					})
			);
		};
		void read();
		return () => {
			isCurrent = false;
		};
	}, [key]);
	// Only the workspaces asked for now, so one removed from Home is let go with its pages
	return React.useMemo(() => {
		const listed = new Set(key.split('\n'));
		return Object.fromEntries(
			Object.entries(glimpses).filter(([workspace]) => listed.has(workspace))
		);
	}, [glimpses, key]);
}

// A workspace's pages Home reads, enough to fill Recent from one workspace
const PAGES_PER_WORKSPACE = 12;
