import React from 'react';
import { defineBlock, isBlockIcon, type TBlockDefinition, type TBlockPartProps } from '../../spec';

/*
 * An app's block, ```` ```example.habits.heatmap@1 ```` with a YAML body: a code fence whose language is the block's
 * identity, which every other reader keeps as code (body spec 9.6). Its spec is made from the app's manifest, so the
 * `/` menu, Turn into and agents learn it as they learn a built-in; its view is the apps module's frame, through the
 * host's `apps` capability. The YAML shows above the frame while the caret is in it, as a diagram's code does. The
 * block's anchor names this one block, so an app keeps state for it alone, see docs/apps.md.
 */

/** An app's block as its manifest declares it, the data `appBlock` makes a spec of */
export interface TAppBlockEntry {
	/** The app's id, `example.habits` */
	app: string;
	/** The app's name, the `/` menu's group its blocks show in */
	appName: string;
	/** The block's name in the app, `heatmap` */
	name: string;
	version: number;
	label: string;
	description: string;
	icon: string | null;
	keywords: readonly string[];
	examples: readonly string[];
	/** Its height before its page tells its own, in pixels */
	height: number | null;
}

/** The block of an app's manifest entry, claiming its identity up to its version */
export function appBlock(entry: TAppBlockEntry): TBlockDefinition {
	const identity = `${entry.app}.${entry.name}@${String(entry.version)}`;
	const height = entry.height;
	const Part: React.FC<TBlockPartProps> = (props) => <AppPart {...props} height={height} />;
	Part.displayName = `AppBlock(${identity})`;
	return defineBlock({
		id: `${entry.app}.${entry.name}`,
		label: entry.label,
		description: entry.description,
		examples: entry.examples,
		icon: isBlockIcon(entry.icon) ? entry.icon : 'shapes',
		markdown: { code: entry.name, owner: entry.app, version: entry.version },
		content: { code: true },
		attrs: { info: { type: 'string', default: identity } },
		group: entry.appName,
		slash: [
			{
				id: `${entry.app}.${entry.name}`,
				label: entry.label,
				about: entry.description,
				keywords: [...entry.keywords, entry.appName.toLowerCase()]
			}
		],
		view: {
			className: 'kioku-source kioku-app-block',
			preview: Part,
			handle: { top: ':scope' }
		}
	});
}

/**
 * A block of an app this workspace doesn't have, or doesn't have in that version: its fence kept as written, saying
 * which app it needs, as an unknown container is a frame (body spec 9.7)
 */
export const missingApp = defineBlock({
	id: 'app-missing',
	label: 'Block of a missing app',
	description:
		"An app's block on a device or workspace without that app, kept as written and saying which app it needs.",
	examples: ['```acme.habits.heatmap@1\ndatabase: habits\n```\n'],
	icon: 'shapes',
	markdown: { code: '*', owner: '*' },
	content: { code: true },
	attrs: { info: { type: 'string' } },
	view: {
		className: 'kioku-source kioku-app-block',
		preview: (props) => <AppPart {...props} height={null} />,
		handle: { top: ':scope' }
	}
});

const AppPart: React.FC<TBlockPartProps & { height: number | null }> = (props) => {
	const {
		host,
		attrs,
		source,
		setSource,
		edit,
		isSelected,
		pagePath,
		readOnly,
		height,
		anchor,
		place
	} = props;
	const references = host.references;
	const Block = host.apps?.Block;
	const identity = String(attrs['info'] ?? '').split(/\s+/)[0] ?? '';
	if (Block == null) {
		return <pre className="kioku-app-source">{source}</pre>;
	}
	return (
		<Block
			identity={identity}
			source={source}
			onSourceChange={setSource}
			onEdit={edit}
			isSelected={isSelected}
			pagePath={pagePath}
			readOnly={readOnly}
			height={height}
			anchor={anchor}
			anchored={references != null && !readOnly ? () => references.anchor(place) : null}
		/>
	);
};
