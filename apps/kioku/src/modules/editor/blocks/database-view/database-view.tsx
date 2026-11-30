import type React from 'react';
import { Table2Icon } from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec';

/** The database module's view, through the host; changing its view, filter or sort rewrites the fence's YAML */
const DatabaseViewPart: React.FC<TBlockPartProps> = (props) => {
	const { host, source, isSelected, setSource, remove, pagePath, readOnly } = props;
	return (
		<host.DatabaseView
			source={source}
			isSelected={isSelected}
			onSourceChange={setSource}
			onRemove={remove}
			pagePath={pagePath}
			readOnly={readOnly}
		/>
	);
};

/**
 * Database view: one of a database's views in a page, like Notion's linked views, configured by the YAML of a
 * ```` ```kioku-view ```` fence
 */
export const databaseView = defineBlock({
	id: 'view',
	label: 'Database view',
	icon: Table2Icon,
	markdown: { fence: 'view' },
	content: 'none',
	group: 'Kioku',
	slash: [
		{
			id: 'view',
			label: 'Database',
			// One entry, as the block's panel offers a new database in the page or as a page, or links one
			keywords: ['database view', 'linked view', 'inline', 'full page', 'table', 'board', 'embed']
		}
	],
	view: { className: 'kioku-embed', preview: DatabaseViewPart }
});
