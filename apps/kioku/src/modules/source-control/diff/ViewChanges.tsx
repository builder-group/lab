import React from 'react';
import { ArrowRightIcon, Button } from '@/components';
import { commands, type SettingsChange, type ViewPart } from '@/environment';
import { cn } from '@/lib';
import {
	allProperties,
	describeLinkedView,
	describeProperty,
	describeSchemaChange,
	useDatabaseFolders,
	useDatabaseSchemas,
	type TDatabaseSchema,
	type TSchemaChange,
	type TViewBlock
} from '../../database';
import { parentPath, useWorkspace } from '../../workspace';
import { ADDED_WORDS, REMOVED_WORDS } from '../change-colors';
import { DiffView } from './DiffView';

/**
 * A changed ` ```kioku.view ` block in words, "Media › Inbox · Gallery · Date is within next 7 days" before and
 * after, with its YAML behind Show YAML
 */
export const ViewBlockChange: React.FC<TViewBlockChangeProps> = (props) => {
	const { before, after, view } = props;
	// As Rust reads them, with a view's groups as the window's plain union
	const [was, is] = [view.before as TViewBlock | null, view.after as TViewBlock | null];
	const words = useViewWords([was, is]);
	const old = words(was);
	const next = words(is);
	const label = old == null ? 'Adds a view block' : next == null ? 'Removes a view block' : null;
	return (
		<Explained before={before} after={after}>
			{label != null ? <p className="text-muted text-xs">{label}</p> : null}
			<BeforeAfter before={old} after={next} />
		</Explained>
	);
};

interface TViewBlockChangeProps {
	/** The whole block with its fence lines, or '' when it is new or removed */
	before: string;
	after: string;
	/** The block before and now as Rust reads it */
	view: ViewPart;
}

/**
 * Reads one of `blocks` in words: an inline database by its name, and a linked view by its views,
 * "Media › Inbox · Gallery · Date is within next 7 days", joined by "; ". `null` for no block.
 */
function useViewWords(blocks: (TViewBlock | null)[]): (block: TViewBlock | null) => string | null {
	const schemas = useDatabaseSchemas();
	const { folders: named } = useDatabaseFolders(
		blocks.flatMap((block) =>
			block == null
				? []
				: block.kind === 'database'
					? [block.database]
					: block.views.map((view) => view.database)
		),
		schemas
	);
	const schemaOf = (database: string | null | undefined): TDatabaseSchema | undefined => {
		const folder = database == null ? null : named?.get(database);
		return folder == null ? undefined : schemas.get(folder);
	};
	return (block) => {
		if (block == null) {
			return null;
		}
		if (block.kind === 'database') {
			const { database } = block;
			return schemaOf(database)?.title ?? database?.split('/').at(-1) ?? 'No database';
		}
		return block.views
			.map((view) => {
				const schema = schemaOf(view.database);
				return describeLinkedView(view, schema == null ? [] : allProperties(schema), schema?.title);
			})
			.join('; ');
	};
}

/**
 * A database.yaml change in words, "View “Inbox” added" or "Filter added: Status is Done", with its YAML behind Show
 * YAML
 */
export const SchemaChanges: React.FC<TSchemaChangesProps> = (props) => {
	const { path, before, after } = props;
	const workspace = useWorkspace();
	// Both texts as Rust reads them, as the database's file in its folder
	const changes = useChanges(JSON.stringify([path, before, after]), async () => {
		const folder = parentPath(path);
		const [old, next] = await Promise.all([
			commands.checkDatabase(workspace.root, folder, before),
			commands.checkDatabase(workspace.root, folder, after)
		]);
		return describeSchemaChange(old, next);
	});
	if (changes == null) {
		return null;
	}
	if (!changes.length) {
		// Only comments or formatting changed, which only the YAML shows
		return <DiffView before={before} after={after} />;
	}
	return (
		<Explained before={before} after={after}>
			{changes.map((change) => (
				<SchemaChangeLine key={change.label} change={change} />
			))}
		</Explained>
	);
};

interface TSchemaChangesProps {
	/** The database.yaml */
	path: string;
	before: string;
	after: string;
}

/** "View “This Week”" with a line for each part of it that changed, "Filter added: Status is Done" */
const SchemaChangeLine: React.FC<{ change: TSchemaChange }> = (props) => {
	const { change } = props;
	return (
		<div className="flex flex-col gap-0.5">
			<p className="text-base-content text-sm font-medium">{change.label}</p>
			{change.details.map((detail) => (
				<p
					key={`${detail.label}:${detail.before ?? ''}:${detail.after ?? ''}`}
					className="text-base-content flex flex-wrap items-baseline gap-x-1.5 pl-3 text-sm"
				>
					{detail.label !== '' ? (
						<span className="text-muted">
							{detail.label}
							{/* The space keeps "Filter added: Status is Done" one sentence when read or copied */}
							{detail.before != null || detail.after != null ? ': ' : ''}
						</span>
					) : null}
					{detail.before != null ? (
						<del className={detail.after == null ? REMOVED_WORDS : 'text-muted line-through'}>
							{detail.before}
						</del>
					) : null}
					{detail.before != null && detail.after != null ? (
						<ArrowRightIcon aria-label="becomes" className="text-subtle size-3 self-center" />
					) : null}
					{detail.after != null ? <span className={ADDED_WORDS}>{detail.after}</span> : null}
				</p>
			))}
		</div>
	);
};

/**
 * A kioku.yaml change in words, "Favorites changed" with what was added or removed, "Sidebar order changed", the
 * workspace's new name or a property's new type, with its YAML behind Show YAML. Rust says what changed
 * (`describe_settings_change`); this says it in words.
 */
export const SettingsChanges: React.FC<{ before: string; after: string }> = (props) => {
	const { before, after } = props;
	const workspace = useWorkspace();
	const read = useChanges(JSON.stringify([before, after]), () =>
		commands.describeSettingsChange(workspace.root, before, after)
	);
	if (read == null) {
		return null;
	}
	const changes = read.map((change) =>
		settingsWords(change, (path) => workspace.tree.pageTitle(path))
	);
	if (!changes.length) {
		// Only comments or formatting changed, which only the YAML shows
		return <DiffView before={before} after={after} />;
	}
	return (
		<Explained before={before} after={after}>
			{changes.map((change) => (
				<div key={change.label} className="flex flex-col gap-0.5">
					<p className="text-base-content text-sm font-medium">{change.label}</p>
					{change.added?.map((title) => (
						<p key={`added:${title}`} className="text-base-content pl-3 text-sm">
							Added <span className={ADDED_WORDS}>{title}</span>
						</p>
					))}
					{change.removed?.map((title) => (
						<p key={`removed:${title}`} className="text-base-content pl-3 text-sm">
							Removed <span className={REMOVED_WORDS}>{title}</span>
						</p>
					))}
					{change.before !== undefined || change.after !== undefined ? (
						<div className="pl-3">
							<BeforeAfter before={change.before ?? null} after={change.after ?? null} />
						</div>
					) : null}
				</div>
			))}
		</Explained>
	);
};

interface TSettingsWords {
	/** "Favorites changed", "Favorites reordered", "Sidebar order changed", "Workspace name" */
	label: string;
	/** Pages and databases the change adds to or removes from a list, by title */
	added?: string[];
	removed?: string[];
	/** What a value was and becomes, such as the workspace's name */
	before?: string | null;
	after?: string | null;
}

function settingsWords(
	change: SettingsChange,
	pageTitle: (path: string) => string
): TSettingsWords {
	switch (change.kind) {
		case 'favorites':
			return {
				label: 'Favorites changed',
				added: change.added.map(pageTitle),
				removed: change.removed.map(pageTitle)
			};
		case 'favoritesReordered':
			return { label: 'Favorites reordered' };
		case 'order':
			return { label: 'Sidebar order changed' };
		case 'name':
			return { label: 'Workspace name', before: change.before, after: change.after };
		case 'propertyType':
			return {
				label: `Property “${change.name}”`,
				before: change.before == null ? null : describeProperty(change.before),
				after: change.after == null ? null : describeProperty(change.after)
			};
		case 'other':
			return { label: 'Other settings changed' };
	}
}

/**
 * The changes `read` finds between the two texts `key` stands for, `null` until it has and none when it can't, so the
 * texts show as they are
 */
function useChanges<GChange>(key: string, read: () => Promise<GChange[]>): GChange[] | null {
	const [found, setFound] = React.useState<{ key: string; changes: GChange[] } | null>(null);
	const readNow = React.useEffectEvent(read);
	React.useEffect(() => {
		let isCurrent = true;
		void readNow()
			.catch((error: unknown) => {
				console.error(error);
				return [];
			})
			.then((changes) => {
				if (isCurrent) {
					setFound({ key, changes });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [key]);
	return found?.key === key ? found.changes : null;
}

/** A change in words, with its raw text one click away */
const Explained: React.FC<{ before: string; after: string; children: React.ReactNode }> = (
	props
) => {
	const { before, after, children } = props;
	const [isShowingYaml, setIsShowingYaml] = React.useState(false);
	return (
		<div className="flex flex-col gap-1 py-0.5 text-sm whitespace-normal">
			{children}
			<Button
				variant="ghost"
				aria-expanded={isShowingYaml}
				className="text-muted -ml-2 self-start"
				onClick={() => setIsShowingYaml(!isShowingYaml)}
			>
				{isShowingYaml ? 'Hide YAML' : 'Show YAML'}
			</Button>
			{isShowingYaml ? (
				<DiffView
					before={before}
					after={after}
					className="bg-base-100 -mx-1.5 rounded px-1.5 py-1 font-mono whitespace-pre-wrap"
				/>
			) : null}
		</div>
	);
};

const BeforeAfter: React.FC<{ before: string | null; after: string | null }> = (props) => {
	const { before, after } = props;
	return (
		<div className="flex flex-col gap-0.5">
			{before != null ? (
				<p
					className={cn(
						'w-fit rounded-(--radius-inline)',
						after == null ? REMOVED_WORDS : 'text-muted line-through'
					)}
				>
					{before}
				</p>
			) : null}
			{before != null && after != null ? (
				<ArrowRightIcon aria-label="becomes" className="text-subtle size-icon-xs" />
			) : null}
			{after != null ? (
				<p>
					<span className={ADDED_WORDS}>{after}</span>
				</p>
			) : null}
		</div>
	);
};
