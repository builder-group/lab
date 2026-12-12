import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { toasts, tryOrTell } from '@/components';
import { DATABASE_FILE } from '@/environment';
import { cn } from '@/lib';
import { PAGE_TITLE, PageFrame } from '@/ui';
import { DatabasePageView, useDatabaseSchema, ViewStatus } from '../database';
import type { TLineEditorHandle } from '../editor';
import { LineText, TitleField } from '../links';
import {
	joinPath,
	ownerPath,
	useIsReadOnly,
	useWorkspace,
	useWrittenTitle,
	type PageCx,
	type TPageIcon,
	type WorkspaceCx
} from '../workspace';
import { PageCover, PageHeader, type THeaderKey } from './PageHeader';
import { DatabasePanel, type TPagePanelSlot } from './PagePanel';
import { $textPlaces, setTextMode, textPlace as textPlaceOf } from './text-mode';
import { TextMode } from './TextMode';

/**
 * A database folder's page: its cover, icon and title like a page's, then its views and rows. With `panel`, it also
 * renders its page panel there. With `textPlace`, it shows its `database.yaml` as text in place of itself while text
 * mode is on for it there, see `TextMode`.
 */
export const DatabasePage: React.FC<TDatabasePageProps> = (props) => {
	const { folder, panel = null, textPlace = null } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const database = useDatabaseSchema(folder);
	const { schema, editSchema } = database;
	const isTextMode = useCompute(
		$textPlaces,
		(places) => textPlace != null && places.has(textPlace),
		[textPlace]
	);
	// Once the page showed, text mode is the person's to switch on, and takes the caret
	const [hasShown, setHasShown] = React.useState(!isTextMode);
	if (!isTextMode && !hasShown) {
		setHasShown(true);
	}

	if (schema == null) {
		// Its title is known from the files, so it shows at once, with why its views aren't there yet under it
		return (
			<PageFrame width="full" className="pt-0">
				<PageHeader
					owner={folder}
					icon={null}
					hasCover={false}
					readOnly
					layout="inline"
					isTight
					onSet={() => {}}
					onSetIcon={() => {}}
				>
					<h1 className={cn(PAGE_TITLE, DATABASE_TITLE)}>
						{workspace.tree.titleOf(folder) || 'New database'}
					</h1>
				</PageHeader>
				<ViewStatus error={database.error} />
			</PageFrame>
		);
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
	const pagePanel =
		panel != null
			? createPortal(<DatabasePanel folder={folder} slot={panel} />, panel.element)
			: null;
	if (isTextMode && !isReadOnly) {
		return (
			<>
				<DatabaseText folder={folder} autoFocus={hasShown} />
				{pagePanel}
			</>
		);
	}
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
				<DatabasePageView folder={folder} schema={schema} database={database} />
			</PageFrame>
			{pagePanel}
		</>
	);
};

interface TDatabasePageProps {
	folder: string;
	/** Where the page panel shows, while it does */
	panel?: TPagePanelSlot | null;
	/** Where the database follows text mode, see `textPlace`: a tab's does, and the side peek's doesn't */
	textPlace?: string | null;
}

/**
 * A database's `database.yaml` as text. Its typing is saved and merged as a page's in text mode is, by a `PageCx` of the
 * file. YAML that doesn't read stays typed, and the bar says why; leaving it, also by closing the page, tells so and
 * keeps it for the next time. A title typed here gives the folder its name once the mode is left.
 */
const DatabaseText: React.FC<{ folder: string; autoFocus: boolean }> = (props) => {
	const { folder, autoFocus } = props;
	const workspace = useWorkspace();
	const [page] = React.useState(() =>
		workspace.openPage(joinPath(folder, DATABASE_FILE), { isTab: true, isTextMode: true })
	);
	const text = useFeatureState(page.$text);
	const problem = useFeatureState(page.$problem);
	// The text as last typed, `null` before any typing
	const typedRef = React.useRef<string | null>(null);
	React.useEffect(() => {
		const leave = page.mount();
		return () => {
			leave();
			void leaveText(workspace, page, typedRef.current);
		};
	}, [workspace, page]);

	if (text == null) {
		return null;
	}
	return (
		<TextMode
			initial={text}
			language="yaml"
			problem={problem}
			readOnly={false}
			autoFocus={autoFocus}
			caret={0}
			onReady={(handle) => page.setText(handle)}
			onChange={(next) => {
				typedRef.current = next;
				page.saveText(next);
			}}
		/>
	);
};

async function leaveText(
	workspace: WorkspaceCx,
	page: PageCx,
	typed: string | null
): Promise<void> {
	const before = page.$text.get();
	await page.flush();
	const folder = ownerPath(page.path);
	const unsaved = page.unsavedOnClose();
	if (unsaved != null) {
		const id = toasts.add({
			title: `“${workspace.tree.pageTitle(folder)}” wasn't saved`,
			description: `${unsaved.problem}. Your typing is kept here until you go on with it.`,
			type: 'error',
			actionProps: {
				children: 'Edit as YAML',
				onClick: () => {
					workspace.tabs.open(folder);
					const tab = workspace.tabs.$current.get().id;
					setTextMode(textPlaceOf(tab, workspace.paths.pageKey(folder)), true);
				}
			}
		});
		workspace.openPages.keepTyping(page.path, { ...unsaved, toast: id });
		return;
	}
	if (before != null && typed != null && titleLine(typed) !== titleLine(before)) {
		await tryOrTell("Couldn't rename the database", async () => {
			await workspace.pages.nameByTitle(folder);
		});
	}
}

function titleLine(yaml: string): string | undefined {
	return /^title:.*$/m.exec(yaml)?.[0];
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
