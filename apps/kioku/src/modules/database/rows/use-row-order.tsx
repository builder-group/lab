import React from 'react';
import { Button, Dialog, DialogContent, DialogTitle, tellError } from '@/components';
import { commands, type RowQuery } from '@/environment';
import { baseName, useWorkspace } from '../../workspace';
import type { TView } from '../database';
import type { TViews } from '../properties/PropertyMenu';
import { orderAfterDrop, type TRowRun } from './row-order';

// The most rows a query can ask for, so it answers every one
const EVERY_ROW = 2 ** 32 - 1;

/**
 * Where rows dragged in a view land: the one place a table or a board writes the view's `order` from a drop, by
 * `orderAfterDrop`. In a view with a sort, a drop first asks Notion's "Would you like to remove sorting?": Remove
 * takes the sort away and keeps every row as it showed, with the drop, as the order; Don't remove leaves both.
 * `query` is the view's.
 */
export function useRowOrder(view: TView, views: TViews | null, query: RowQuery): TRowOrder {
	const { root } = useWorkspace();
	const [asking, setAsking] = React.useState<TRowDrop | null>(null);
	const isSorted = view.sorts.length > 0;

	const write = (order: string[], isUnsorting: boolean): void => {
		views?.updateView((v) => (isUnsorting ? { ...v, sorts: [], order } : { ...v, order }));
	};

	const place = (drop: TRowDrop): void => {
		if (views == null) {
			return;
		}
		if (isSorted) {
			setAsking(drop);
			return;
		}
		const { moved, run, at } = drop;
		const near = orderAfterDrop(view.order ?? [], run, moved, at);
		if (near != null) {
			write(near, false);
			return;
		}
		// The rows known don't reach a row the order names, so read those above them from the group's first
		void drop
			.widen()
			.then((wide) => {
				const order = orderAfterDrop(view.order ?? [], wide.run, moved, wide.at);
				if (order != null) {
					write(order, false);
				}
			})
			.catch((error: unknown) => tellError("Couldn't move the pages", error));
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
		// The rows as the sort showed them become the order, as Notion keeps them, with the drop: every one, also
		// those not fetched or that a search leaves out, in the sort's order, which each group's rows show in
		void commands
			.queryRows(root, {
				...query,
				groupBy: null,
				subGroupBy: null,
				search: null,
				calculate: [],
				offset: 0,
				limit: EVERY_ROW
			})
			.then(({ rows }) => {
				const names = rows.map((row) => baseName(row.path));
				// The order names every row, so the drop's neighbors place it, and the other rows stay
				const near = { names: drop.run.names, isFromStart: false, isToEnd: false };
				write(orderAfterDrop(names, near, drop.moved, drop.at) ?? names, true);
			})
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
	/** Whether the view sorts, so a drop asks to remove the sort first */
	isSorted: boolean;
	/** Writes the order the rows of `drop` land in, asking first to remove the view's sort */
	place: (drop: TRowDrop) => void;
	/** The question about the sort, to render beside the rows */
	dialog: React.ReactNode;
}

/** Rows dropped in a group of a view: what lands, the rows known there and where among them */
export interface TRowDrop {
	/** The file names of the rows dropped, in the order they show */
	moved: string[];
	run: TRowRun;
	/** Where in `run.names` they land, before the name at this index */
	at: number;
	/** The drop's group from its first row through those known, read where `run` doesn't reach a row the order names */
	widen: () => Promise<TWideRows>;
	/** The person kept the sort, so the rows stay where they were */
	onCancel?: () => void;
}

/** A drop's group from its first row through those known, and the drop's place among them */
export interface TWideRows {
	run: TRowRun;
	at: number;
}
