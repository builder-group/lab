import React from 'react';
import { Button, Dialog, DialogContent, DialogTitle, tellError } from '@/components';
import type { TView } from '../database';
import type { TViews } from '../properties/PropertyMenu';
import { orderAfterDrop, type TRowRun } from './row-order';

/**
 * Where rows dragged in a view land: the one place a table or a board writes the view's `order` from a drop, by
 * `orderAfterDrop`. In a view with a sort, a drop first asks Notion's "Would you like to remove sorting?": Remove
 * takes the sort away and keeps the rows as they showed, with the drop, as the order; Don't remove leaves both.
 */
export function useRowOrder(view: TView, views: TViews | null): TRowOrder {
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
		// The rows as the sort showed them become the order, as Notion keeps them, with the drop
		void drop
			.widen()
			.then((wide) => {
				const order = orderAfterDrop(wide.titles, wide.run, drop.moved, wide.at) ?? wide.titles;
				write(order, true);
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
				<Button variant="outline" intent="error" autoFocus onClick={() => answer(true)}>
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
	/** The titles of the rows dropped, in the order they show */
	moved: string[];
	run: TRowRun;
	/** Where in `run.titles` they land, before the title at this index */
	at: number;
	/**
	 * The rows from the view's first through those known, read where `run` doesn't reach a row the order names, and
	 * when a sort goes, whose order they then keep
	 */
	widen: () => Promise<TWideRows>;
	/** The person kept the sort, so the rows stay where they were */
	onCancel?: () => void;
}

/** Every row from the view's first through those known, and the drop's group and place among them */
export interface TWideRows {
	/** Every group's titles from its first row, in the order they show */
	titles: string[];
	run: TRowRun;
	at: number;
}
