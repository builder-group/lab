import type React from 'react';
import { Table2Icon } from '@/components';
import { APP_BLOCK_GROUP, defineBlock, type TBlockPartProps } from '../../spec';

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
	description:
		"A database's rows in the page, as a saved view shows them or with the block's own filter, sort and grouping, and tabs of views.",
	examples: [
		'```kioku-view@1\ndatabase: work/projects\nview: Active\nfilter:\n  - property: Owner\n    contains: $this\nlimit: 25\n```\n'
	],
	icon: Table2Icon,
	markdown: { fence: 'view' },
	content: 'none',
	group: APP_BLOCK_GROUP,
	slash: [
		{
			id: 'view',
			label: 'Database - Inline',
			// Its panel offers a new database or links one there is, Notion's linked view
			keywords: ['database', 'database view', 'linked view', 'view block', 'table', 'board']
		}
	],
	// The handle sits on the view's name, its heading
	view: { className: 'kioku-view-block', preview: DatabaseViewPart, handle: { center: 'h3' } }
});
