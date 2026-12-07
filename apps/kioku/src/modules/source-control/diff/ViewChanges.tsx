import React from 'react';
import { ArrowRightIcon, Button } from '@/components';
import { commands, type SettingsChange, type ViewBlock, type ViewPart } from '@/environment';
import { cn } from '@/lib';
import {
	allProperties,
	describeProperty,
	describeSchemaChange,
	describeViewBlock,
	useDatabaseFolders,
	useDatabaseSchemas,
	type TSchemaChange,
	type TViewBlock,
	type TViewBlockSpec
} from '../../database';
import { parentPath, useWorkspace } from '../../workspace';
import { DiffView } from './DiffView';

/**
 * A changed ` ```kioku-view ` block in words, "Media › Inbox · Gallery · Date is within next 7 days" before and
 * after, with its YAML behind Show YAML
 */
export const ViewBlockChange: React.FC<TViewBlockChangeProps> = (props) => {
	const { before, after, view } = props;
	const words = useViewWords([view.before, view.after]);
	const old = words(view.before);
	const next = words(view.after);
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
 * Reads one of `blocks` in words, "Media › Inbox · Gallery · Date is within next 7 days", each tab of a block with
 * tabs by its name and joined by "; ", `null` for no block
 */
function useViewWords(blocks: (ViewBlock | null)[]): (block: ViewBlock | null) => string | null {
	const schemas = useDatabaseSchemas();
	const tabsOf = (block: ViewBlock): { name: string | null; view: TViewBlockSpec }[] =>
		(block as TViewBlock).tabs ?? [{ name: null, view: (block as TViewBlock).view }];
	const named = useDatabaseFolders(
		blocks.flatMap((block) => (block == null ? [] : tabsOf(block).map((t) => t.view.database))),
		schemas
	);
	return (block) => {
		if (block == null) {
			return null;
		}
		return tabsOf(block)
			.map(({ name, view }) => {
				const folder = view.database == null ? null : (named?.get(view.database) ?? null);
				const schema = folder == null ? null : schemas.get(folder);
				return describeViewBlock(view, schema == null ? [] : allProperties(schema), name);
			})
			.join('; ');
	};
}

/** A database.yaml change in words, "View “Inbox” added" or "Filter added: Status is Done", with its YAML behind Show YAML */
export const SchemaChanges: React.FC<TSchemaChangesProps> = (props) => {
	const { path, before, after } = props;
	const workspace = useWorkspace();
	const [read, setRead] = React.useState<{ key: string; changes: TSchemaChange[] } | null>(null);
	const key = JSON.stringify([path, before, after]);

	// Both texts as Rust reads them, as the database's file in its folder
	React.useEffect(() => {
		let isCurrent = true;
		const folder = parentPath(path);
		void Promise.all([
			commands.checkDatabase(workspace.root, folder, before),
			commands.checkDatabase(workspace.root, folder, after)
		])
			.then(([old, next]) => describeSchemaChange(old, next))
			.catch((error: unknown) => {
				console.error(error);
				return [];
			})
			.then((changes) => {
				if (isCurrent) {
					setRead({ key, changes });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key, path, before, after]);

	if (read?.key !== key) {
		return null;
	}
	const { changes } = read;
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
						<del
							className={cn(
								'line-through',
								detail.after == null ? 'text-error-ink decoration-error-ink/70' : 'text-muted'
							)}
						>
							{detail.before}
						</del>
					) : null}
					{detail.before != null && detail.after != null ? (
						<ArrowRightIcon aria-label="becomes" className="text-subtle size-3 self-center" />
					) : null}
					{detail.after != null ? (
						<span className="bg-success/20 dark:bg-success/32 rounded-(--radius-inline)">
							{detail.after}
						</span>
					) : null}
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
	const [read, setRead] = React.useState<{ key: string; changes: SettingsChange[] } | null>(null);
	const key = JSON.stringify([before, after]);

	React.useEffect(() => {
		let isCurrent = true;
		void commands
			.describeSettingsChange(before, after)
			.catch((error: unknown) => {
				console.error(error);
				return [];
			})
			.then((changes) => {
				if (isCurrent) {
					setRead({ key, changes });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [key, before, after]);

	if (read?.key !== key) {
		return null;
	}
	const changes = read.changes.map((change) =>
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
							Added{' '}
							<span className="bg-success/20 dark:bg-success/32 rounded-(--radius-inline)">
								{title}
							</span>
						</p>
					))}
					{change.removed?.map((title) => (
						<p key={`removed:${title}`} className="text-base-content pl-3 text-sm">
							Removed{' '}
							<span className="text-error-ink decoration-error-ink/70 line-through">{title}</span>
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
				size="regular"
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
						after == null
							? 'text-error-ink decoration-error-ink/70 line-through'
							: 'text-muted line-through'
					)}
				>
					{before}
				</p>
			) : null}
			{before != null && after != null ? (
				<ArrowRightIcon aria-label="becomes" className="text-subtle size-(--icon-xs)" />
			) : null}
			{after != null ? (
				<p>
					<span className="bg-success/20 dark:bg-success/32 rounded-(--radius-inline)">
						{after}
					</span>
				</p>
			) : null}
		</div>
	);
};
