import React from 'react';
import { Button, Dialog, DialogContent, DialogTitle, tellError } from '@/components';
import { commands, type RowQuery } from '@/environment';
import { useWorkspace } from '../../workspace';
import type { TView } from '../database';
import type { TViews } from '../properties/PropertyMenu';

/**
 * Where rows dragged in a view land: the one place a table or a board writes the view's `order` from a drop. Rust
 * works out the order (`place_rows`), and whether the drop agrees with the view's sort: a drop among rows the sort
 * ties writes their order, and one that would break the sort first asks Notion's "Would you like to remove
 * sorting?". Remove takes the sort away and keeps every row as it showed, with the drop; Don't remove leaves both.
 * `query` is the view's.
 */
export function useRowOrder(view: TView, views: TViews | null, query: RowQuery): TRowOrder {
	const { root } = useWorkspace();
	const [asking, setAsking] = React.useState<TRowDrop | null>(null);
	const isSorted = view.sorts.length > 0;

	// The order Rust places the rows in, from the view's order as it shows, also while its last change is saving
	const placed = (drop: TRowDrop, isUnsorting: boolean): Promise<string[] | null> =>
		commands
			.placeRows(
				root,
				{ ...query, order: view.order ?? null },
				{
					moved: drop.moved,
					group: drop.group,
					sub: drop.sub,
					after: drop.after,
					before: drop.before,
					unsort: isUnsorting
				}
			)
			.then((placement) => (placement.kind === 'order' ? placement.order : null));

	const write = (order: string[], isUnsorting: boolean): void => {
		views?.updateView((v) => (isUnsorting ? { ...v, sorts: [], order } : { ...v, order }));
	};

	const place = async (drop: TRowDrop, onPlaced?: () => void): Promise<void> => {
		if (views == null) {
			return;
		}
		try {
			const order = await placed(drop, false);
			if (order == null) {
				setAsking(drop);
				return;
			}
			onPlaced?.();
			write(order, false);
		} catch (error) {
			tellError("Couldn't move the pages", error);
		}
	};

	const answer = (isRemoving: boolean): void => {
		const drop = asking;
		setAsking(null);
		if (drop == null) {
			return;
		}
		if (!isRemoving) {
			drop.onCancel?.();
			return;
		}
		void placed(drop, true)
			.then((order) => write(order ?? [], true))
			.catch((error: unknown) => tellError("Couldn't move the pages", error));
	};

	const dialog = (
		<Dialog
			open={asking != null}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					answer(false);
				}
			}}
		>
			<DialogContent className="max-w-(--w-card) gap-1 p-3">
				<DialogTitle className="mb-2 text-center text-sm">
					Would you like to remove sorting?
				</DialogTitle>
				<Button variant="soft" intent="error" autoFocus onClick={() => answer(true)}>
					Remove
				</Button>
				<Button variant="ghost" onClick={() => answer(false)}>
					Don't remove
				</Button>
			</DialogContent>
		</Dialog>
	);

	return { canOrder: views != null, isSorted, place, dialog };
}

export interface TRowOrder {
	/** Whether the view's order can change, where its views can */
	canOrder: boolean;
	/** Whether the view sorts, so a drop orders only rows the sort ties */
	isSorted: boolean;
	/**
	 * Writes the order the rows of `drop` land in, calling `onPlaced` right before, or asks to remove the view's sort
	 * when the drop would break it
	 */
	place: (drop: TRowDrop, onPlaced?: () => void) => Promise<void>;
	/** The question about the sort, to render beside the rows */
	dialog: React.ReactNode;
}

/** Rows dropped in a group of a view, by the rows they land between */
export interface TRowDrop {
	/** The file names of the rows dropped, in the order they show */
	moved: string[];
	/** The values of the group and sub-group they land in, as the query's groups give them, `null` without */
	group: unknown;
	sub: unknown;
	/** The file name of the row they land right after in the group, `null` at its start */
	after: string | null;
	/** The file name of the row they land right before in the group, `null` at its end */
	before: string | null;
	/** The person kept the sort, so the rows stay where they were */
	onCancel?: () => void;
}
