import React from 'react';
import { LineText } from '../../../links';
import { ShownTitle, useTitleLine } from '../../../workspace';

/**
 * A row's name where it shows, with its date mentions and page links as its editor draws them, so nothing moves as it
 * is typed, see `NameEditor`. A click is the row's, so a link opens by ⌘-click, as in a text property.
 */
export const RowName: React.FC<TRowNameProps> = React.memo((props) => {
	const { path } = props;
	const line = useTitleLine(path);
	if ('text' in line) {
		return <ShownTitle path={path} />;
	}
	return <LineText line={line} path={path} linkOpens="modifier" className="kioku-name" />;
});

interface TRowNameProps {
	path: string;
}
