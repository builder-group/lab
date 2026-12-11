import React from 'react';
import {
	APP_BLOCK_GROUP,
	defineBlock,
	useBlockAction,
	type TBlockPartProps,
	type TDatabaseViewProps
} from '../../spec';

/**
 * The database module's view, through the host's database capability; changing its view, filter or sort rewrites
 * the fence's YAML. Without the capability, the block shows nothing. The block menu's Open as page and Open in side
 * peek go to the view, which knows its database.
 */
const DatabaseViewPart: React.FC<TBlockPartProps> = (props) => {
	const { host, source, isSelected, setSource, remove, pagePath, readOnly } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const actionsRef = React.useRef<TDatabaseViewProps['actionsRef']['current']>(null);
	useBlockAction(rootRef, (id, press) => actionsRef.current?.(id, press) ?? false);
	const View = host.database?.View;
	if (View == null) {
		return null;
	}
	return (
		<div ref={rootRef} className="contents">
			<View
				source={source}
				isSelected={isSelected}
				onSourceChange={setSource}
				onRemove={remove}
				pagePath={pagePath}
				readOnly={readOnly}
				actionsRef={actionsRef}
			/>
		</div>
	);
};

/**
 * Database view: one of a database's views in a page, like Notion's linked views, configured by the YAML of a
 * ```` ```kioku.view@1 ```` fence
 */
export const databaseView = defineBlock({
	id: 'view',
	label: 'Database view',
	description:
		"A database's rows in the page, as a saved view shows them or with the block's own filter, sort and grouping, and tabs of views.",
	examples: [
		'```kioku.view@1\ndatabase: work/projects\nview: Active\nfilter:\n  - property: Owner\n    contains: $this\nlimit: 25\n```\n'
	],
	icon: 'table-2',
	// Notion's linked view's menu opens its database as a page or in the side peek
	actions: [
		{ id: 'open-page', label: 'Open as page', icon: 'full-page' },
		{ id: 'open-peek', label: 'Open in side peek', icon: 'side-peek' }
	],
	markdown: { fence: 'view', version: 1 },
	content: 'none',
	group: APP_BLOCK_GROUP,
	slash: [
		{
			id: 'view',
			label: 'Database - Inline',
			about: 'A new database in this page.',
			// Its panel offers a new database first
			keywords: ['database', 'database view', 'view block', 'table', 'board']
		},
		{
			id: 'linked-view',
			// Notion's "Linked view of data source", whose panel offers the databases there are
			label: 'Linked view of database',
			about: 'Shows a database from elsewhere, with its own views.',
			keywords: ['database', 'database view', 'link to database', 'view block'],
			source: 'database:'
		}
	],
	// The handle sits on the view's name, its heading
	view: { className: 'kioku-view-block', preview: DatabaseViewPart, handle: { center: 'h3' } }
});
