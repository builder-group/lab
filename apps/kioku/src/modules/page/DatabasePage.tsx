import React from 'react';
import { createPortal } from 'react-dom';
import { cn, errorMessage } from '@/lib';
import { PAGE_TITLE, PageFrame } from '@/ui';
import { DatabaseBody, useDatabaseSchema } from '../database';
import { useIsReadOnly, useWorkspace, type TPageIcon } from '../workspace';
import { PageCover, PageHeader, type THeaderKey } from './PageHeader';
import { DatabasePanel, type TPagePanelSlot } from './PagePanel';

/**
 * A database folder's page: its cover, icon and title like a page's, then its views and rows. With `panel`, it also
 * renders its page panel there.
 */
export const DatabasePage: React.FC<TDatabasePageProps> = (props) => {
	const { folder, panel = null } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const database = useDatabaseSchema(folder);
	const { schema, editSchema } = database;

	if (schema == null) {
		return null;
	}
	const setKey = (key: THeaderKey, value: string | number | null): void => {
		if (key === 'cover') {
			// Another cover, or none, starts from the middle again
			const cover = typeof value === 'string' ? value : null;
			void editSchema({ kind: 'setCover', cover, position: null });
		} else {
			const position = typeof value === 'number' ? value : null;
			void editSchema({ kind: 'setCover', cover: schema.cover ?? null, position });
		}
	};
	const setIcon = (icon: TPageIcon | null): void => {
		void editSchema({ kind: 'setIcon', icon: icon?.value ?? null });
		workspace.tree.showIcon(folder, icon);
	};
	// The cover's image path is relative to the database folder, as a page's is to the page
	const coverBase = `${folder}/database.yaml`;
	return (
		<>
			{schema.cover != null ? (
				<PageCover
					path={coverBase}
					cover={schema.cover}
					position={schema.coverPosition ?? null}
					readOnly={isReadOnly}
					onSet={setKey}
				/>
			) : null}
			<PageFrame width="full" className="pt-0">
				<PageHeader
					owner={folder}
					icon={schema.icon ?? null}
					hasCover={schema.cover != null}
					readOnly={isReadOnly}
					layout="inline"
					isTight
					onSet={setKey}
					onSetIcon={setIcon}
				>
					<DatabaseTitle folder={folder} readOnly={isReadOnly} />
				</PageHeader>
				<DatabaseBody folder={folder} schema={schema} database={database} />
			</PageFrame>
			{panel != null
				? createPortal(<DatabasePanel folder={folder} slot={panel} />, panel.element)
				: null}
		</>
	);
};

interface TDatabasePageProps {
	folder: string;
	/** Where the page panel shows, while it does */
	panel?: TPagePanelSlot | null;
}

/**
 * The database's name, which renames its folder as Notion's database title renames the database. An untitled one
 * shows "New database" as Notion's does, and one just made takes the caret. Enter and Esc leave it, keeping what was
 * typed. A refused rename, such as a name a page there has, keeps the old name and says why under it.
 */
const DatabaseTitle: React.FC<TDatabaseTitleProps> = (props) => {
	const { folder, readOnly } = props;
	const workspace = useWorkspace();
	const inputRef = React.useRef<HTMLInputElement>(null);
	const title = workspace.tree.titleOf(folder);
	const [draft, setDraft] = React.useState(title);
	const [draftFor, setDraftFor] = React.useState(title);
	const [refusal, setRefusal] = React.useState<string | null>(null);
	if (draftFor !== title) {
		setDraftFor(title);
		setDraft(title);
		setRefusal(null);
	}
	const edit = (next: string): void => {
		setDraft(next);
		// The tab, the sidebar and links show the name as it is typed, before the rename writes it
		workspace.showTitle(folder, next.trim() === title ? null : { text: next });
	};

	// A database just made takes the keys typed since it was asked for
	React.useEffect(() => {
		const held = workspace.newPageHold.take(folder);
		const input = inputRef.current;
		const typed = held?.release() ?? '';
		if (held == null || input == null) {
			return;
		}
		input.focus();
		const [title = ''] = typed.split('\n');
		if (title !== '') {
			// eslint-disable-next-line react-hooks/set-state-in-effect -- the held keys are read once the title is on screen
			edit(title);
		}
		// Note: once per opening, as `NewPageHold.take` answers once
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [workspace, folder]);

	const commit = (next: string): void => {
		if (next.trim() === title) {
			edit(title);
			return;
		}
		void workspace.pages.rename(folder, next).catch((error: unknown) => {
			edit(title);
			setRefusal(errorMessage(error));
		});
	};

	if (readOnly) {
		return (
			<h1 className={cn(PAGE_TITLE, DATABASE_TITLE)}>{title === '' ? 'New database' : title}</h1>
		);
	}
	// The heading names the database for screen readers, as a page's title does
	return (
		<h1 aria-label={title === '' ? 'New database' : title}>
			<input
				ref={inputRef}
				value={draft}
				onChange={(e) => {
					edit(e.target.value);
					setRefusal(null);
				}}
				onBlur={(e) => commit(e.currentTarget.value)}
				onKeyDown={(e) => {
					if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'Escape') {
						e.preventDefault();
						e.currentTarget.blur();
					}
				}}
				placeholder="New database"
				aria-label="Database title"
				aria-invalid={refusal != null}
				aria-describedby={refusal != null ? 'database-title-refusal' : undefined}
				className={cn(PAGE_TITLE, DATABASE_TITLE)}
			/>
			{refusal != null ? (
				<span
					id="database-title-refusal"
					role="alert"
					className="text-error-ink mt-1 block text-sm font-normal"
				>
					{refusal}
				</span>
			) : null}
		</h1>
	);
};

// Notion's full-page database title, 32px against a page's 40px, so its views come up sooner
const DATABASE_TITLE = 'text-(length:--content-title-sm)';

interface TDatabaseTitleProps {
	folder: string;
	readOnly: boolean;
}
