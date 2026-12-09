import React from 'react';
import { Kbd, SearchFieldButton } from '@/components';

/**
 * Notion's search at the top of a sidebar: a field-like row with its shortcut, opening ⌘K. It stays in place in every
 * mode of the workspace's sidebar and in Kioku settings', so there is one search, in one place.
 */
export const SearchField: React.FC<{ label: string; onClick: () => void }> = (props) => {
	const { label, onClick } = props;
	return (
		<SearchFieldButton
			aria-label="Search"
			onClick={onClick}
			trailing={<Kbd variant="chip">⌘K</Kbd>}
		>
			{label}
		</SearchFieldButton>
	);
};
