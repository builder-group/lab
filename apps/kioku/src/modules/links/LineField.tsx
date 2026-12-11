import type React from 'react';
import { LineEditor, type TLineEditorProps } from '../editor';
import { openTargetOf, useWorkspace } from '../workspace';
import { linkIcon, linkTitle } from './link-icon';
import { LinkSearchPopup } from './LinkSearchPopup';

/**
 * A line of text typed in the workspace, such as a page's title, its name in a table's cell or a text property: the
 * editor's line with the workspace's pages in its `@` and `[[` menu, and its links opening and drawn as the page at
 * `path` has them
 */
export const LineField: React.FC<TLineFieldProps> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	return (
		<LineEditor
			{...props}
			isTemplate={workspace.tree.entry(path)?.templateOf != null}
			openLink={(target, press) => void workspace.openLink(target, openTargetOf(press), path)}
			watchLinkIcon={(target, onIcon) =>
				workspace.links.watch(path, target, (link) =>
					onIcon(linkIcon(workspace, link), linkTitle(workspace, link))
				)
			}
			LinkSearchPopup={LinkSearchPopup}
		/>
	);
};

export type TLineFieldProps = Omit<
	TLineEditorProps,
	'isTemplate' | 'openLink' | 'watchLinkIcon' | 'LinkSearchPopup'
>;
