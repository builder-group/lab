import React from 'react';
import { ChipRemove } from '../internal';
import { cn } from '../lib';

/**
 * A thing named in a value, such as a related page in a relation or the branch versions are saved on: its icon and
 * title on a quiet fill, as Notion's page chips. The title is cut at its end, except that a last part in brackets
 * stays whole, so "2026-11-30 (other device)" reads apart from the day it copies; the whole title shows on hover.
 * With `onOpen` it is a button that opens what it names, underlined on hover; with `onRemove` a × inside it, at its
 * end, removes the value, as Notion's chips have it. `isMuted` is for something gone, such as a link to no page.
 */
export const Chip: React.FC<TChipProps> = (props) => {
	const { icon, title, isMuted = false, onOpen, onRemove, removeLabel, className } = props;
	const content = (
		<>
			{icon}
			<ChipTitle title={title} />
		</>
	);
	const part = 'flex h-full min-w-0 items-center gap-1';
	return (
		// Chips keep their width and a full cell clips the last one, like Notion, rather than squeezing every chip
		// down to its icon
		<span
			data-slot="chip"
			className={cn(
				'bg-fill-subtle text-value inline-flex h-(--h-chip) max-w-56 shrink-0 items-center gap-0.5 rounded pl-1.5 transition-colors duration-100',
				onRemove != null ? 'pr-0.5' : 'pr-1.5',
				onOpen != null && 'hover:bg-fill-hover',
				isMuted ? 'text-subtle' : 'text-base-content',
				className
			)}
		>
			{onOpen != null ? (
				<button
					type="button"
					title={title}
					onClick={(event) => {
						event.stopPropagation();
						onOpen(event);
					}}
					onAuxClick={(event) => {
						if (event.button === 1) {
							event.stopPropagation();
							onOpen(event);
						}
					}}
					className={cn(
						part,
						'decoration-base-content/17 focus-visible:outline-ring rounded-(--radius-inline) underline-offset-2 outline-none hover:underline'
					)}
				>
					{content}
				</button>
			) : (
				<span title={title} className={part}>
					{content}
				</span>
			)}
			{onRemove != null ? (
				<ChipRemove label={removeLabel ?? `Remove ${title}`} onRemove={onRemove} />
			) : null}
		</span>
	);
};

export interface TChipProps {
	/** 14px, such as a page's icon at the `link` size */
	icon?: React.ReactNode;
	title: string;
	isMuted?: boolean;
	/** Told the click, or the middle click, so ⌘ and the wheel can open it elsewhere */
	onOpen?: (event: React.MouseEvent) => void;
	onRemove?: () => void;
	/** The ×'s name, "Remove" and the title unless given */
	removeLabel?: string;
	className?: string;
}

/** A chip's title, cut at its end, a last part in brackets kept whole */
const ChipTitle: React.FC<{ title: string }> = (props) => {
	const { title } = props;
	const parts = /^(.+?) (\([^()]+\))$/.exec(title);
	if (parts == null) {
		return <span className="truncate">{title}</span>;
	}
	return (
		<span className="flex min-w-0">
			<span className="truncate">{parts[1]}</span>
			{/* A space's width that stays after the ellipsis, which a trailing space wouldn't */}
			<span className="ml-[0.25em] shrink-0">{parts[2]}</span>
		</span>
	);
};
