import React from 'react';
import type { TIcon } from '../display/icons';
import { Kbd } from '../display/Kbd';
import { Button, type TButtonProps } from '../input/Button';
import { cn } from '../lib';

/**
 * A way to start, as a row of a Mac app's welcome window, Xcode's: its icon on a small plate, its title in the text's
 * color and a quiet line under it on what it does. The whole row is one ghost button, so it reads as something to do
 * rather than as a hint, and its hover is the gray every button answers the pointer with. The title names it and the
 * line describes it, for screen readers too. Rows of a group abut and line their plates up with what sits above them,
 * so a caller pulls the group out by the row's inset, `-mx-2.5`. A `shortcut` shows at the row's end in the faint tone,
 * as a menu's row shows its key, so the row teaches the key that does the same.
 */
export const ActionRow: React.FC<TActionRowProps> = (props) => {
	const { icon: Icon, title, detail, shortcut, className, ...rest } = props;
	const detailId = React.useId();
	return (
		<Button
			data-slot="action-row"
			variant="ghost"
			size="auto"
			aria-label={title}
			aria-describedby={detailId}
			className={cn(
				'w-full justify-start gap-3 rounded-(--radius-card) px-2.5 py-2 text-left [--intent-text:var(--base-content)]',
				className
			)}
			{...rest}
		>
			<span
				aria-hidden
				className="bg-fill-subtle text-muted flex size-(--icon-tile) shrink-0 items-center justify-center rounded"
			>
				<Icon className="size-(--icon-base)" />
			</span>
			<span aria-hidden className="flex min-w-0 flex-1 flex-col gap-px">
				<span className="text-base-content truncate text-sm font-medium">{title}</span>
				<span id={detailId} className="text-subtle truncate text-xs">
					{detail}
				</span>
			</span>
			{shortcut != null ? (
				<Kbd aria-hidden className="text-faint shrink-0 text-sm">
					{shortcut}
				</Kbd>
			) : null}
		</Button>
	);
};

export type TActionRowProps = Omit<
	TButtonProps,
	'variant' | 'intent' | 'size' | 'shape' | 'title'
> & {
	icon: TIcon;
	/** What it does, in a few words, which names it: "New workspace…" */
	title: string;
	/** A quiet line on what it does: "Start in an empty folder" */
	detail: string;
	/** The key that does the same, such as "⌘N", at the row's end */
	shortcut?: string;
	className?: string;
};
