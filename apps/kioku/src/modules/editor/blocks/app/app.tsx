import React from 'react';
import { Button, type TIcon } from '@/components';
import {
	APPS_BLOCK_GROUP,
	defineBlock,
	isBlockIcon,
	useBlockAction,
	useBlockPanel,
	type TBlockAction,
	type TBlockDefinition,
	type TBlockPartProps
} from '../../spec';

/*
 * An app's block, ```` ```example.habits.heatmap@1 ```` with a YAML body: a code fence whose language is the block's
 * identity, which every other reader keeps as code (body spec 9.6). Its spec is made from the app's manifest, so the
 * `/` menu, Turn into and agents learn it as they learn a built-in; its view is the apps module's frame, through the
 * host's `apps` capability. The block is the app's own UI: a click selects it, as an embed in Notion, and its YAML opens
 * only when asked, from Edit YAML in its block menu or Enter on the selected block, in a popover under it as an
 * equation's TeX does, where Enter is Done and Shift+Enter a new line. The block's anchor names this one block, so an
 * app keeps state for it alone, see docs/apps.md.
 */

/** Edit YAML, the block menu's way to the block's data as text */
const EDIT_YAML: TBlockAction = { id: 'edit-yaml', label: 'Edit YAML', icon: 'code' };

/**
 * Settings ›, the block menu's submenu of the block's settings as its manifest declares them, and Edit YAML for the
 * rest of its data, which the apps module draws (`useBlockPanel`)
 */
const SETTINGS: TBlockAction = {
	id: 'settings',
	label: 'Settings',
	icon: 'sliders-horizontal',
	panel: true
};

/** “<App> settings…”, the block menu's way to the app's page in Settings › Apps, where what the app shares is set */
export const APP_SETTINGS_ID = 'app-settings';

/** An app's block as its manifest declares it, the data `appBlock` makes a spec of */
export interface TAppBlockEntry {
	/** The app's id, `example.habits` */
	app: string;
	/** The app's name, which the `/` menu shows beside its blocks and finds them by */
	appName: string;
	/** The block's name in the app, `heatmap` */
	name: string;
	version: number;
	label: string;
	description: string;
	icon: string | null;
	/** The app's own mark, its emoji or image, which the `/` menu draws in place of `icon` so its blocks show whose */
	glyph: TIcon | null;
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
		...(entry.glyph != null ? { glyph: entry.glyph } : {}),
		markdown: { code: entry.name, owner: entry.app, version: entry.version },
		content: { code: true },
		attrs: { info: { type: 'string', default: identity } },
		actions: [
			SETTINGS,
			{ id: APP_SETTINGS_ID, label: `${entry.appName} settings…`, icon: 'app-window' }
		],
		// One Apps section, each row with its app's icon and, where its name doesn't say it, the app's name
		group: APPS_BLOCK_GROUP,
		slash: [
			{
				id: `${entry.app}.${entry.name}`,
				label: entry.label,
				...(entry.label.toLowerCase().includes(entry.appName.toLowerCase())
					? {}
					: { from: entry.appName }),
				about: entry.description,
				keywords: [...entry.keywords, entry.appName.toLowerCase()]
			}
		],
		view: {
			className: 'kioku-source kioku-app-block',
			preview: Part,
			source: 'popover',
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
	actions: [EDIT_YAML],
	view: {
		className: 'kioku-source kioku-app-block',
		preview: (props) => <AppPart {...props} height={null} />,
		source: 'popover',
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
		select,
		isSelected,
		pagePath,
		readOnly,
		height,
		anchor,
		place,
		openMenu
	} = props;
	const references = host.references;
	const Block = host.apps?.Block;
	const identity = String(attrs['info'] ?? '').split(/\s+/)[0] ?? '';
	const rootRef = React.useRef<HTMLDivElement>(null);
	const settingsPanel = useBlockPanel(rootRef, SETTINGS.id);
	useBlockAction(rootRef, (id) => {
		if (readOnly || id !== EDIT_YAML.id) {
			return false;
		}
		edit();
		return true;
	});
	// A click on the block selects it, as on an embed, rather than opening its YAML as the preview's click would; a
	// click in the app's own frame never reaches the page
	React.useEffect(() => {
		const element = rootRef.current;
		if (element == null) {
			return;
		}
		const onMouseDown = (event: MouseEvent): void => {
			const target = event.target as HTMLElement;
			if (event.button !== 0 || target.closest('button, a, input, select, textarea') != null) {
				return;
			}
			event.stopPropagation();
			event.preventDefault();
			select();
		};
		element.addEventListener('mousedown', onMouseDown);
		return () => element.removeEventListener('mousedown', onMouseDown);
	}, [select]);
	if (Block == null) {
		return <pre className="kioku-app-source">{source}</pre>;
	}
	return (
		<div ref={rootRef} className="kioku-app-part">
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
				settingsPanel={readOnly ? null : settingsPanel}
				onOpenSettings={() => {
					if (rootRef.current != null) {
						openMenu(rootRef.current, SETTINGS.id);
					}
				}}
			/>
			{!readOnly ? (
				<Button
					variant="default"
					intent="primary"
					className="kioku-source-done"
					onMouseDown={(event) => event.preventDefault()}
					onClick={select}
				>
					Done ↵
				</Button>
			) : null}
		</div>
	);
};
