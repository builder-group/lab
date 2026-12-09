import React from 'react';
import { ContentRow, PlusIcon } from '@/components';
import { cn } from '@/lib';

/**
 * Notion's "+ New page" at a view's end, or a group's, where a click takes a title and Enter adds the row and stays
 * in the view. As a `row` it is as wide as the view and tints on hover, a click anywhere on it taking the title, as a
 * list's and an empty table's are. As a `button` it is a small button under a table's rows that widens with the title
 * typed, as Notion's.
 */
export const NewRow: React.FC<{
	onCreate: (title: string) => Promise<void>;
	label?: string;
	variant?: 'row' | 'button';
	className?: string;
}> = (props) => {
	const { onCreate, label = 'New page', variant = 'row', className } = props;
	const [title, setTitle] = React.useState('');
	const input = (
		<input
			value={title}
			onChange={(e) => setTitle(e.target.value)}
			onKeyDown={(e) => {
				const next = title.trim();
				if (e.key === 'Enter' && next !== '') {
					setTitle('');
					void onCreate(next);
				}
			}}
			placeholder={PLACEHOLDER}
			aria-label={label}
			size={1}
			className="text-base-content placeholder:text-faint text-value w-full min-w-0 bg-transparent outline-none"
		/>
	);
	const content = (
		<>
			<PlusIcon className="size-(--icon-sm) shrink-0" />
			{variant === 'row' ? (
				input
			) : (
				// As wide as its placeholder, then as the title typed: an unseen copy of the text sizes the field
				<span className="grid min-w-0 *:col-start-1 *:row-start-1">
					<span aria-hidden className="text-value invisible overflow-hidden whitespace-pre">
						{title === '' ? PLACEHOLDER : title}
					</span>
					{input}
				</span>
			)}
		</>
	);
	return variant === 'row' ? (
		// Square, as it runs the view's width under a table's or a list's rows
		<ContentRow
			render={<label />}
			className={cn('text-faint cursor-text gap-1.5 rounded-none', className)}
		>
			{content}
		</ContentRow>
	) : (
		<label
			className={cn(
				// size: New under a board's column or a gallery, a large control, Notion's
				'control-large text-faint hover:bg-fill-hover focus-within:bg-fill-hover inline-flex h-(--control-h) max-w-full cursor-text items-center gap-1.5 rounded px-2 transition-colors duration-100',
				className
			)}
		>
			{content}
		</label>
	);
};

const PLACEHOLDER = 'New page';
