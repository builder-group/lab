import React from 'react';
import { PlusIcon } from '@/components';

/**
 * "New page" at a view's end, or a group's: type a title and press Enter to add a row and stay in the view
 */
export const NewRow: React.FC<{ onCreate: (title: string) => Promise<void>; label?: string }> = (
	props
) => {
	const { onCreate, label = 'New page' } = props;
	const [title, setTitle] = React.useState('');
	return (
		<div className="text-faint flex h-8 items-center gap-1.5 px-2">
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
		</div>
	);
};
