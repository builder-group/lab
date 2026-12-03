import React from 'react';
import { PlusIcon } from '@/components';

/**
 * Notion's "+ New page" at a view's end, or a group's: a row as wide as the view that tints on hover, where a click
 * anywhere on it takes a title, and Enter adds the row and stays in the view
 */
export const NewRow: React.FC<{ onCreate: (title: string) => Promise<void>; label?: string }> = (
	props
) => {
	const { onCreate, label = 'New page' } = props;
	const [title, setTitle] = React.useState('');
	return (
		<label className="text-faint hover:bg-base-content/4 flex h-8 cursor-text items-center gap-1.5 px-2 transition-colors duration-100">
			<PlusIcon className="size-(--icon-sm)" />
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
				placeholder="New page"
				aria-label={label}
				className="text-base-content placeholder:text-faint flex-1 bg-transparent text-sm outline-none"
			/>
		</label>
	);
};
