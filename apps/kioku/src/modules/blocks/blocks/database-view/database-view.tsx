import { Table2 } from 'lucide-react';
import React from 'react';
import { settingsBlock } from '../../kit/settings-block';
import type { TBlockViewProps } from '../../types';

/**
 * Database view: a database's table, list or gallery in a page, like Notion's linked views. The database is
 * data, a folder with `database.yaml`; this block shows one of its views, configured by the fence's YAML.
 *
 *   ```kioku-view
 *   database: Reading list
 *   view: All books
 *   ```
 */
export const databaseView = settingsBlock({
	id: 'view',
	name: 'kioku-view',
	node: 'kioku_view',
	label: 'Database view',
	icon: Table2,
	menu: { group: 'Kioku', keywords: ['database', 'linked view', 'table', 'embed'] },
	view: (props) => <DatabaseViewBlock {...props} />
});

/** Shows the view through the host, see `TBlockHost.DatabaseView` */
const DatabaseViewBlock: React.FC<TBlockViewProps> = (props) => {
	const { host, ...view } = props;
	return <host.DatabaseView {...view} />;
};
