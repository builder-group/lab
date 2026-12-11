import React from 'react';
import { commands, type ViewBlock } from '@/environment';
import { useWorkspace } from '../../workspace';
import type { TView } from '../database';

/**
 * A ` ```kioku.view ` block as Rust reads it (`read_view_block`), one of two things: an inline database, the database
 * itself with its own views, or a linked view, with views of its own. See crates/kioku-markdown/SPEC.md, "View".
 */
export type TViewBlock =
	| Extract<ViewBlock, { kind: 'database' }>
	| (Omit<Extract<ViewBlock, { kind: 'views' }>, 'views'> & { views: TView[] });

/**
 * The block of the YAML `source`, and what reads it again from other YAML, such as the block's with an edit made,
 * resolving once it shows. The block is `null` until it is first read; while its source changes, the one read last
 * stays, so a block the person changes keeps showing until Rust answers. Read again when `databases` changes, since
 * what doesn't fit them is among the block's diagnostics.
 */
export function useViewBlock(source: string, databases: unknown): TViewBlockState {
	const { root } = useWorkspace();
	const [block, setBlock] = React.useState<TViewBlock | null>(null);
	// Only the newest read shows, and one it overtakes is done with it, so whoever waits for one finds the block shown
	const newestRef = React.useRef<Promise<void>>(Promise.resolve());

	const show = React.useCallback(
		(yaml: string): Promise<void> => {
			const reading: Promise<void> = commands.readViewBlock(root, yaml).then((read) => {
				if (reading !== newestRef.current) {
					return newestRef.current;
				}
				const next = read as TViewBlock;
				setBlock((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
				return undefined;
			});
			newestRef.current = reading;
			return reading;
		},
		[root]
	);

	React.useEffect(() => {
		show(source).catch((error: unknown) => console.error(error));
	}, [show, source, databases]);

	return { block, show };
}

interface TViewBlockState {
	block: TViewBlock | null;
	show: (yaml: string) => Promise<void>;
}
