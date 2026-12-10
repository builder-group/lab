import React from 'react';
import { commands, type BlockTab, type BlockView, type ViewPatch } from '@/environment';
import type { TFilterGroup } from '../database';

/**
 * One view of a ` ```kioku-view ` block: a database's saved view shown in a page, with `own` what this block sets over
 * it, its own filters added and the rest replacing the view's, as Rust reads the block (`read_view_blocks`). See
 * crates/kioku-markdown/SPEC.md, "View".
 */
export type TViewBlockSpec = Omit<BlockView, 'own'> & {
	own: Omit<ViewPatch, 'name' | 'groups'> & { groups?: TFilterGroup[] | null };
};

/** A tab of a block with `tabs:`: its label and the view it shows */
export type TViewBlockTab = Omit<BlockTab, 'view'> & { view: TViewBlockSpec };

/** A view block as Rust reads it: the block as one view, and its tabs when it has `tabs:` */
export interface TViewBlock {
	view: TViewBlockSpec;
	tabs?: TViewBlockTab[];
	/** `show_title: false`, which hides the database's name over the block */
	isTitleHidden: boolean;
}

/**
 * The blocks of `sources`, each a block's YAML, as Rust reads them, in their order; `null` until the first are read.
 * While other sources are read, the blocks read last stay, so a block the person changes keeps showing until Rust
 * answers its new text.
 */
export function useViewBlocks(sources: readonly string[]): TViewBlock[] | null {
	const key = JSON.stringify(sources);
	const [read, setRead] = React.useState<TViewBlock[] | null>(null);

	React.useEffect(() => {
		let isCurrent = true;
		void commands
			.readViewBlocks(JSON.parse(key) as string[])
			.then((blocks) => {
				if (isCurrent) {
					setRead(blocks as TViewBlock[]);
				}
			})
			.catch((error: unknown) => console.error(error));
		return () => {
			isCurrent = false;
		};
	}, [key]);

	return read;
}
