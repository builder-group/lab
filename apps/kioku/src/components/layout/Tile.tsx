import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn, renderPlainButton } from '../lib';

/**
 * A thing to open, shown as a card in a grid, as Figma's file browser and Notion's Recently visited show theirs: a
 * preview on top, then its name with what leads it and a badge, and lines of meta below. The whole card is one
 * button; `actions`, such as a ⋯ menu or ×, show over the preview's corner on hover and focus, beside the button rather
 * than inside it. `dashed` is a card for something not made yet, such as a tour to start. `previewSize` sets the
 * preview's band by what it shows, on the gallery's preview heights: `base` for a workspace's page in small, `sm` for
 * a page's own, and `none` for a card that is only its name and lines, with no band at all.
 */
export const Tile: React.FC<TTileProps> = (props) => {
	const {
		variant,
		previewSize,
		preview,
		leading,
		title,
		badge,
		meta = [],
		actions,
		className,
		...rest
	} = props;
	return (
		<div data-slot="tile" className={cn('group/tile relative h-full min-w-0', className)}>
			<ButtonPrimitive render={renderPlainButton} className={tileVariants({ variant })} {...rest}>
				{previewSize === 'none' ? null : (
					<span aria-hidden className={previewVariants({ variant, previewSize })}>
						{preview}
					</span>
				)}
				<span
					className={cn(
						'flex min-w-0 flex-col gap-1 px-3 pt-2.5 pb-3',
						// Without a band, the actions sit over the title's end, which keeps clear of them
						previewSize === 'none' && actions != null && 'pr-9'
					)}
				>
					<span className="flex min-w-0 items-center gap-1.5">
						{leading}
						<span className="text-base-content min-w-0 truncate text-sm font-medium">{title}</span>
						{badge}
					</span>
					{meta.map((line, index) => (
						<span
							// eslint-disable-next-line @eslint-react/no-array-index-key -- the lines keep their order
							key={index}
							title={typeof line === 'string' ? line : undefined}
							className="text-subtle min-w-0 truncate text-xs"
						>
							{line}
						</span>
					))}
				</span>
			</ButtonPrimitive>
			{actions != null ? (
				<span className="pointer-events-none absolute top-1.5 right-1.5 flex gap-0.5 opacity-0 transition-opacity duration-100 group-hover/tile:pointer-events-auto group-hover/tile:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 has-data-popup-open:pointer-events-auto has-data-popup-open:opacity-100">
					{actions}
				</span>
			) : null}
		</div>
	);
};

export type TTileProps = Omit<ButtonPrimitive.Props, 'title' | 'className'> &
	VariantProps<typeof previewVariants> & {
		/** What the card shows of the thing, drawn from it, such as a page in small; nothing with `previewSize="none"` */
		preview?: React.ReactNode;
		/** Before the title, such as an avatar or an icon */
		leading?: React.ReactNode;
		title: React.ReactNode;
		/** After the title, such as "Open" */
		badge?: React.ReactNode;
		/**
		 * Lines below the title, each cut to the card's width: where it is, then when it was edited. A line of text shows in
		 * full on hover; a line that is a node, such as a path cut in its middle, carries its own `title`.
		 */
		meta?: readonly React.ReactNode[];
		/** Buttons over the preview's corner, shown on hover and focus */
		actions?: React.ReactNode;
		className?: string;
	};

// The axes, which Settings › Components shows each of
export const TILE_VARIANTS = ['card', 'dashed'] as const;
export const TILE_PREVIEW_SIZES = ['base', 'sm', 'none'] as const;

const tileVariants = cva(
	'focus-visible:outline-ring flex h-full w-full flex-col overflow-hidden rounded-(--radius-card) text-left transition-[background-color,border-color,box-shadow] duration-100 outline-none select-none',
	{
		variants: {
			variant: {
				card: 'bg-base-100 shadow-card hover:shadow-plate hover:bg-surface-hover active:bg-surface-pressed border-[0.5px] border-(--card-edge)',
				dashed:
					'border-separator-strong hover:border-separator-strong hover:bg-fill-hover active:bg-fill-pressed border border-dashed bg-transparent'
			} satisfies Record<(typeof TILE_VARIANTS)[number], string>
		},
		defaultVariants: { variant: 'card' }
	}
);

const previewVariants = cva('relative flex w-full shrink-0 overflow-hidden', {
	variants: {
		variant: {
			card: 'bg-base-300 border-separator border-b-[0.5px]',
			dashed: 'text-faint items-center justify-center'
		} satisfies Record<(typeof TILE_VARIANTS)[number], string>,
		// The band's height, a gallery card's at medium and small; `none` draws no band
		previewSize: {
			base: 'h-(--h-card-preview)',
			sm: 'h-(--h-card-preview-sm)',
			none: 'hidden'
		} satisfies Record<(typeof TILE_PREVIEW_SIZES)[number], string>
	},
	defaultVariants: { variant: 'card', previewSize: 'base' }
});
