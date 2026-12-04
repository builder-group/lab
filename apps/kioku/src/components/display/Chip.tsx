import React from 'react';
import { cn } from '@/lib';
import { XIcon } from './icons';

/**
 * A thing named in a value, such as a related page in a relation or the branch versions are saved on: its icon and
 * title on a quiet fill, as Notion's page chips. The title is cut at its end, except that a last part in brackets
 * stays whole, so "2026-11-30 (other device)" reads apart from the day it copies; the whole title shows on hover.
 * With `onOpen` it is a button that opens what it names, underlined on hover; with `onRemove` a × follows it.
 * `isMuted` is for something gone, such as a link to no page.
 */
export const Chip: React.FC<TChipProps> = (props) => {
	const { icon, title, isMuted = false, onOpen, onRemove, removeLabel, className } = props;
	const look = cn(
		'bg-base-content/5 text-value inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded px-1.5',
		isMuted ? 'text-subtle' : 'text-base-content'
	);
	const content = (
		<>
			{icon}
			<ChipTitle title={title} />
		</>
	);
	return (
		// Chips keep their width and a full cell clips the last one, like Notion, rather than squeezing every chip
		// down to its icon
		<span data-slot="chip" className={cn('inline-flex max-w-56 shrink-0 items-center', className)}>
			{onOpen != null ? (
				<button
					type="button"
					title={title}
					onClick={(event) => {
						event.stopPropagation();
						onOpen();
					}}
					className={cn(
						look,
						'hover:bg-base-content/8 decoration-base-content/17 focus-visible:outline-ring underline-offset-2 transition-colors duration-100 outline-none hover:underline'
					)}
				>
					{content}
				</button>
			) : (
				<span title={title} className={look}>
					{content}
				</span>
			)}
			{onRemove != null ? (
				<button
					type="button"
					aria-label={removeLabel ?? `Remove ${title}`}
					onClick={(event) => {
						event.stopPropagation();
						onRemove();
					}}
					className="text-faint hover:text-base-content hover:bg-base-content/5 focus-visible:outline-ring flex size-4 items-center justify-center rounded-(--radius-inline) outline-none"
				>
					<XIcon className="size-(--icon-xs)" />
				</button>
			) : null}
		</span>
	);
};

export interface TChipProps {
	/** 14px, such as a page's icon at the `link` size */
	icon?: React.ReactNode;
	title: string;
	isMuted?: boolean;
	onOpen?: () => void;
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
