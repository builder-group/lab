import React from 'react';
import { commands, type BlockTab, type BlockView, type ViewBlockChange } from '@/environment';
import {
	DEFAULT_VIEW,
	type TFilterGroup,
	type TGroupBy,
	type TSort,
	type TView,
	type TViewType
} from '../database';
import { layoutOf } from '../layouts';

/**
 * One view of a ` ```kioku-view ` block: a database's saved view shown in a page, with this block's own filters
 * added and its sort, layout, grouping, columns and dragged order replacing the view's, as Rust reads the block
 * (`read_view_blocks`). See crates/kioku-markdown/SPEC.md, "View".
 */
export type TEmbedSpec = Omit<BlockView, 'groups'> & { groups?: TFilterGroup[] | null };

/** A tab of a block with `tabs:`: its label and the view it shows */
export type TEmbedTab = Omit<BlockTab, 'view'> & { view: TEmbedSpec };

/** A view block as Rust reads it: the block as one view, and its tabs when it has `tabs:` */
export interface TViewBlock {
	view: TEmbedSpec;
	tabs?: TEmbedTab[];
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

/**
 * The view a block shows: the saved one with the block's filters added and its sort, layout, grouping and
 * columns replacing the view's
 */
export function embedView(spec: TEmbedSpec, views: TView[]): TView {
	const saved =
		spec.view == null ? DEFAULT_VIEW : (views.find((v) => v.name === spec.view) ?? DEFAULT_VIEW);
	const { groupBy: savedGroupBy, ...rest } = saved;
	const groupBy = spec.isUngrouped ? null : (spec.groupBy ?? savedGroupBy);
	const groups = [...(saved.groups ?? []), ...(spec.groups ?? [])];
	return {
		...rest,
		...(spec.type != null ? { type: spec.type } : {}),
		filters: [...saved.filters, ...spec.filters],
		...(groups.length ? { groups } : {}),
		sorts: spec.sorts ?? saved.sorts,
		...(groupBy != null ? { groupBy } : {}),
		...(spec.columns != null ? { columns: spec.columns } : {}),
		...(spec.order != null ? { order: spec.order } : {}),
		...(spec.widths != null ? { widths: { ...saved.widths, ...spec.widths } } : {})
	};
}

export interface TEmbedChange {
	database?: string;
	/** `null` shows all rows */
	view?: string | null;
	filters?: Pick<TView, 'filters' | 'groups'>;
	/** `null` goes back to the saved view's sort */
	sorts?: TSort[] | null;
	type?: TViewType | null;
	/** `none` turns the view's grouping off; `null` goes back to the saved view's */
	groupBy?: TGroupBy | 'none' | null;
	/** `null` goes back to the saved view's columns; an empty list hides every property */
	columns?: string[] | null;
	/** `null` goes back to the saved view's */
	order?: string[] | null;
	/** The block's own column widths; `null` goes back to the saved view's */
	widths?: Record<string, number> | null;
	/** `null` goes back to the embed's default */
	limit?: number | null;
}

/**
 * A change the block's editors made, from the view it showed to the next: only what changed is written, and a
 * value that matches the saved view's goes back to it, so the block stays as short as it can
 */
export function embedChange(current: TView, next: TView, saved: TView): TEmbedChange {
	const same = (a: unknown, b: unknown): boolean =>
		JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
	const change: TEmbedChange = {};
	if (!same(current.filters, next.filters) || !same(current.groups, next.groups)) {
		change.filters = {
			filters: next.filters,
			...(next.groups != null ? { groups: next.groups } : {})
		};
	}
	if (!same(current.sorts, next.sorts)) {
		change.sorts = same(next.sorts, saved.sorts) ? null : next.sorts;
	}
	if (!same(current.groupBy, next.groupBy)) {
		change.groupBy = same(next.groupBy, saved.groupBy) ? null : (next.groupBy ?? 'none');
	}
	if (!same(current.columns, next.columns)) {
		change.columns = same(next.columns, saved.columns) ? null : (next.columns ?? null);
	}
	if (!same(current.order, next.order)) {
		change.order = same(next.order, saved.order) ? null : (next.order ?? null);
	}
	if (!same(current.widths, next.widths)) {
		// Only the widths the view doesn't have
		const own = Object.entries(next.widths ?? {}).filter(([name, w]) => saved.widths?.[name] !== w);
		change.widths = own.length > 0 ? Object.fromEntries(own) : null;
	}
	const layout = layoutOf(next);
	if (layoutOf(current) !== layout) {
		change.type = layout === layoutOf(saved) ? null : layout.type;
	}
	return change;
}

/**
 * A block's change as Rust writes it into the block's YAML (`with_view_block`), keeping its other keys, comments and
 * formatting, in the words `database.yaml`'s views use
 */
export function blockChange(change: TEmbedChange): ViewBlockChange {
	const patch: NonNullable<ViewBlockChange['patch']> = {};
	if (change.filters !== undefined) {
		patch.filters = change.filters.filters;
		patch.groups = change.filters.groups ?? null;
	}
	if (change.sorts !== undefined) {
		// No sort of its own is the saved view's
		patch.sorts = change.sorts ?? [];
	}
	if (change.type !== undefined) {
		patch.type = change.type;
	}
	if (change.groupBy !== undefined && change.groupBy !== 'none') {
		patch.groupBy = change.groupBy;
	}
	if (change.columns !== undefined) {
		patch.columns = change.columns;
	}
	if (change.order !== undefined) {
		patch.order = change.order;
	}
	if (change.widths !== undefined) {
		patch.widths = change.widths;
	}
	return {
		...(change.database !== undefined ? { database: change.database } : {}),
		...(change.view !== undefined ? { view: change.view } : {}),
		...(change.limit !== undefined ? { limit: change.limit } : {}),
		...(change.groupBy === 'none' ? { isUngrouped: true } : {}),
		patch
	};
}
