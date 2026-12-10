import { useCompute } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib';
import { PAGE_TITLE, PageFrame } from '@/ui';
import { DatabaseBody, useDatabaseSchema } from '../database';
import type { TLineEditorHandle } from '../editor';
import { LineText, TitleField } from '../links';
import { useIsReadOnly, useWorkspace, useWrittenTitle, type TPageIcon } from '../workspace';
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
 * The database's title, typed as a page's is and with the same mentions and links, which renames its folder as
 * Notion's database title renames the database. An untitled one shows "New database" as Notion's does, and one just
 * made takes the caret. Enter and Esc leave it, keeping what was typed.
 */
const DatabaseTitle: React.FC<TDatabaseTitleProps> = (props) => {
	const { folder, readOnly } = props;
	const workspace = useWorkspace();
	const editorRef = React.useRef<TLineEditorHandle>(null);
	const line = useWrittenTitle(folder);
	const title = useCompute(workspace.tree.$fileTitles, () => workspace.tree.titleOf(folder), [
		folder
	]);

	// A database just made takes the keys typed since it was asked for
	React.useEffect(() => {
		const editor = editorRef.current;
		const held = workspace.newPageHold.take(folder);
		const typed = held?.release() ?? '';
		if (held == null || editor == null) {
			return;
		}
		editor.focusEnd();
		editor.typeAtEnd(typed.split('\n')[0] ?? '');
		// Note: once per opening, as `NewPageHold.take` answers once
	}, [workspace, folder]);

	// The heading names the database for screen readers, as a page's title does
	const name = title === '' ? 'New database' : title;
	const className = cn(PAGE_TITLE, DATABASE_TITLE);
	if (readOnly) {
		return (
			<h1 className={className}>
				{title === '' ? name : <LineText line={line} path={folder} linkOpens="click" />}
			</h1>
		);
	}
	return (
		<h1 aria-label={name}>
			<TitleField
				line={line}
				path={folder}
				placeholder="New database"
				label="Database title"
				className={className}
				handleRef={editorRef}
			/>
		</h1>
	);
};

// Notion's full-page database title, 32px against a page's 40px, so its views come up sooner
const DATABASE_TITLE = 'text-(length:--content-title-sm)';

interface TDatabaseTitleProps {
	folder: string;
	readOnly: boolean;
}
