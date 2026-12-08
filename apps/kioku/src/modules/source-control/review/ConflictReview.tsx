import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, CheckIcon, EmptyState, tellError } from '@/components';
import type { ConflictFile, ConflictKeep, FileState, SyncConflicts } from '@/environment';
import { cn } from '@/lib';
import { MarkdownText } from '../../editor';
import {
	ownerPath,
	parentPath,
	useWorkspace,
	type TReviewTarget,
	type WorkspaceCx
} from '../../workspace';
import { SourceDiff } from '../diff/SourceDiff';
import { useSplitTexts, useTexts } from '../use-review-data';
import { FileChange } from './FileChange';
import { ReviewFrame } from './ReviewFrame';
import type { TReviewSettings } from './use-review-settings';

/**
 * A file this Mac and another device both changed since they last synced, in words that need no git: "This Mac" and
 * "Other device" side by side, each with its changes marked against the version both had. The person keeps one,
 * keeps both, the other device's as a copy beside it, or edits the text from both. Once every file has a choice,
 * the sync finishes with a version holding both devices' versions, so the side not kept stays in History.
 */
export const ConflictReview: React.FC<TConflictReviewProps> = (props) => {
	const { target, settings } = props;
	const workspace = useWorkspace();
	const conflicts = useFeatureState(workspace.sync.$conflicts);
	const choices = useFeatureState(workspace.sync.$choices);
	const resolved = useFeatureState(workspace.sync.$resolved);
	const [editing, setEditing] = React.useState<string | null>(null);
	if (conflicts == null) {
		return (
			<ReviewFrame target={target} authors={[]} details={null} settings={settings} hasModes={false}>
				{resolved != null ? (
					<Resolved copies={resolved.copies} />
				) : (
					<EmptyState variant="boxed" title="Nothing to choose" className="mx-auto mt-12 max-w-md">
						Every page is the same on both devices.
					</EmptyState>
				)}
			</ReviewFrame>
		);
	}
	const waiting = conflicts.files.filter((f) => choices[f.path] == null);
	const file =
		conflicts.files.find((f) => f.path === target.path) ?? waiting[0] ?? conflicts.files[0];
	if (file == null) {
		return null;
	}
	const choice = choices[file.path] ?? null;
	const isEditing = editing === file.path;

	const choose = (keep: ConflictKeep): void => {
		setEditing(null);
		const next = waiting.find((f) => f.path !== file.path);
		if (next != null) {
			workspace.tabs.openReview({ kind: 'conflict', path: next.path });
		}
		// The last choice saves the merge, and this screen then says what it did
		void workspace.sync.choose(file.path, keep);
	};

	return (
		<ReviewFrame
			target={{ kind: 'conflict', path: file.path }}
			authors={[]}
			details={null}
			settings={settings}
			isWide
		>
			<div className="flex flex-col gap-4">
				{conflicts.files.length > 1 ? (
					<FilePicker files={conflicts.files} current={file.path} choices={choices} />
				) : null}
				<ChoiceBar
					file={file}
					choice={choice}
					isEditing={isEditing}
					onChoose={choose}
					onEdit={() => setEditing(file.path)}
					onChangeChoice={() => workspace.sync.unchoose(file.path)}
				/>
				{isEditing ? (
					<ConflictEditor
						key={file.path}
						path={file.path}
						onCancel={() => setEditing(null)}
						onDone={(text) => choose({ kind: 'edited', text })}
					/>
				) : (
					<Sides key={file.path} conflicts={conflicts} file={file} settings={settings} />
				)}
			</div>
		</ReviewFrame>
	);
};

interface TConflictReviewProps {
	target: Extract<TReviewTarget, { kind: 'conflict' }>;
	settings: TReviewSettings;
}

/**
 * The screen once every file has a choice and the merge is saved, saying where Keep both put the other device's
 * copies, each with Open: "All chosen · Saved", "Kept both: the other device's copy is “2026-11-30 (other device)”
 * in Daily."
 */
const Resolved: React.FC<{ copies: string[] }> = (props) => {
	const { copies } = props;
	const workspace = useWorkspace();
	// A copy's title arrives with the file list read after the merge, which can land after this shows
	useFeatureState(workspace.tree.$fileTitles);
	return (
		<section
			aria-label="All chosen"
			className="border-separator mx-auto mt-12 flex max-w-md flex-col items-center gap-3 rounded-(--radius-card) border-[0.5px] px-4 py-8 text-center"
		>
			<div className="flex flex-col items-center gap-0.5">
				<p className="text-base-content flex items-center gap-1.5 text-sm font-medium">
					<CheckIcon className="text-success-ink size-(--icon-sm)" />
					All chosen · Saved
				</p>
				<p className="text-subtle text-sm">Both devices have the same pages now.</p>
			</div>
			{copies.map((copy) => {
				const folder = parentPath(copy);
				return (
					<div key={copy} className="flex items-center gap-2 text-sm">
						<p className="text-base-content">
							Kept both: the other device&apos;s copy is “{workspace.tree.pageTitle(copy)}”
							{folder === '' ? '' : ` in ${workspace.tree.pageTitle(folder)}`}.
						</p>
						<Button
							variant="ghost"
							size="regular"
							onClick={() => workspace.tabs.open(copy, 'current-tab')}
						>
							Open
						</Button>
					</div>
				);
			})}
		</section>
	);
};

/** What the person does with a file, or what they chose for it, with a way to choose again */
const ChoiceBar: React.FC<TChoiceBarProps> = (props) => {
	const { file, choice, isEditing, onChoose, onEdit, onChangeChoice } = props;
	const workspace = useWorkspace();
	const title = fileTitle(workspace, file.path);
	return (
		<div
			role="group"
			aria-label="Choose what to keep"
			className="bg-base-100 shadow-overlay flex min-h-10 flex-wrap items-center gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-edge) py-1 pr-1.5 pl-3 text-sm"
		>
			<span className="text-base-content min-w-0 flex-1">
				{choice != null ? (
					<>
						<span className="font-medium">{title}</span>: {CHOSEN[choice.kind]}
					</>
				) : (
					<>
						<span className="font-medium">{title}</span> changed on this Mac and on another device.
						<span className="text-subtle"> Both stay in History.</span>
					</>
				)}
			</span>
			<span className="flex shrink-0 flex-wrap items-center gap-1">
				{choice != null ? (
					<Button variant="ghost" size="regular" onClick={onChangeChoice}>
						Choose again
					</Button>
				) : isEditing ? null : (
					<>
						<Button variant="ghost" size="regular" onClick={() => onChoose({ kind: 'here' })}>
							{keepLabel('This Mac', file.here)}
						</Button>
						<Button variant="ghost" size="regular" onClick={() => onChoose({ kind: 'there' })}>
							{keepLabel('Other device', file.there)}
						</Button>
						{file.canKeepBoth ? (
							<Button variant="ghost" size="regular" onClick={() => onChoose({ kind: 'both' })}>
								Keep both
							</Button>
						) : null}
						{file.isText ? (
							<Button variant="solid" size="regular" onClick={onEdit}>
								Edit
							</Button>
						) : null}
					</>
				)}
			</span>
		</div>
	);
};

interface TChoiceBarProps {
	file: ConflictFile;
	choice: ConflictKeep | null;
	isEditing: boolean;
	onChoose: (keep: ConflictKeep) => void;
	onEdit: () => void;
	onChangeChoice: () => void;
}

const CHOSEN: Record<ConflictKeep['kind'], string> = {
	here: "keeping this Mac's",
	there: "keeping the other device's",
	both: "keeping both, the other device's as a copy",
	edited: 'keeping your edit'
};

/** "Keep this Mac's", or "Delete it" when that side deleted the file */
function keepLabel(side: 'This Mac' | 'Other device', state: FileState): string {
	if (state === 'deleted') {
		return 'Delete it';
	}
	return side === 'This Mac' ? "Keep this Mac's" : "Keep the other device's";
}

/** The files in conflict, each opening its own, with the ones chosen on checked */
const FilePicker: React.FC<TFilePickerProps> = (props) => {
	const { files, current, choices } = props;
	const workspace = useWorkspace();
	return (
		<nav aria-label="Files changed on both devices" className="flex flex-wrap gap-1">
			{files.map((f) => (
				<Button
					key={f.path}
					variant="ghost"
					size="regular"
					data-selected={f.path === current ? '' : undefined}
					aria-current={f.path === current ? 'page' : undefined}
					onClick={() => workspace.tabs.openReview({ kind: 'conflict', path: f.path })}
				>
					{choices[f.path] != null ? <CheckIcon /> : null}
					{fileTitle(workspace, f.path)}
				</Button>
			))}
		</nav>
	);
};

interface TFilePickerProps {
	files: ConflictFile[];
	current: string;
	choices: Record<string, ConflictKeep>;
}

/** This Mac's and the other device's file side by side, or in Markdown as one diff from this Mac's to the other's */
const Sides: React.FC<TSidesProps> = (props) => {
	const { conflicts, file, settings } = props;
	const revision = `${conflicts.ours}:${conflicts.theirs}`;
	const base = conflicts.base == null ? null : `${conflicts.base}:${file.path}`;
	const ours = file.here === 'deleted' ? null : `${conflicts.ours}:${file.path}`;
	const theirs = file.there === 'deleted' ? null : `${conflicts.theirs}:${file.path}`;
	const [baseText, oursText] = useTexts(base, ours, revision);
	const [, theirsText] = useTexts(null, theirs, revision);
	if (settings.mode === 'markdown') {
		return (
			<div className="flex flex-col gap-2">
				<div className="grid grid-cols-2 gap-6">
					<SideLabel side="This Mac" state={file.here} />
					<SideLabel side="Other device" state={file.there} />
				</div>
				{oursText !== undefined && theirsText !== undefined ? (
					<SourceDiff path={file.path} before={oursText} after={theirsText} diffStyle="split" />
				) : null}
			</div>
		);
	}
	return (
		<div className="grid grid-cols-2 gap-8">
			<Side
				side="This Mac"
				path={file.path}
				state={file.here}
				before={baseText}
				after={oursText}
				settings={settings}
			/>
			<Side
				side="Other device"
				path={file.path}
				state={file.there}
				before={baseText}
				after={theirsText}
				settings={settings}
			/>
		</div>
	);
};

interface TSidesProps {
	conflicts: SyncConflicts;
	file: ConflictFile;
	settings: TReviewSettings;
}

/** One device's file with its changes marked against the version both devices had */
const Side: React.FC<TSideProps> = (props) => {
	const { side, path, state, before, after, settings } = props;
	const parts = useSplitTexts(before, after);
	return (
		<section aria-label={side} className="flex min-w-0 flex-col gap-3">
			<SideLabel side={side} state={state} />
			{state === 'deleted' ? (
				<EmptyState
					variant="boxed"
					title={`Deleted on ${side === 'This Mac' ? 'this Mac' : 'the other device'}`}
				/>
			) : before !== undefined && after !== undefined && parts !== undefined ? (
				<FileChange
					path={path}
					before={before}
					after={after}
					parts={parts}
					settings={settings}
					changeLabel={side === 'This Mac' ? 'Changed on this Mac' : 'Changed on the other device'}
				/>
			) : null}
		</section>
	);
};

interface TSideProps {
	side: 'This Mac' | 'Other device';
	path: string;
	state: FileState;
	before: string | null | undefined;
	after: string | null | undefined;
	settings: TReviewSettings;
}

const SideLabel: React.FC<{ side: string; state: FileState }> = (props) => {
	const { side, state } = props;
	return (
		<h2 className="text-muted flex items-center gap-2 text-xs font-medium tracking-wide uppercase">
			{side}
			<span className={cn('text-subtle font-normal tracking-normal normal-case')}>
				{STATE_WORDS[state]}
			</span>
		</h2>
	);
};

const STATE_WORDS: Record<FileState, string> = {
	added: 'made here',
	modified: 'changed',
	deleted: 'deleted'
};

/** The file's text from both devices, merged where it merges and both where it doesn't, to edit into one */
const ConflictEditor: React.FC<TConflictEditorProps> = (props) => {
	const { path, onCancel, onDone } = props;
	const workspace = useWorkspace();
	const [draft, setDraft] = React.useState<string | null>(null);
	const textRef = React.useRef('');
	React.useEffect(() => {
		let isCurrent = true;
		void workspace.sync.draft(path).then(
			(found) => {
				if (isCurrent) {
					textRef.current = found;
					setDraft(found);
				}
			},
			(error: unknown) => tellError("Couldn't read both versions", error)
		);
		return () => {
			isCurrent = false;
		};
	}, [workspace, path]);
	return (
		<section aria-label="Edit both versions into one" className="flex flex-col gap-3">
			<p className="text-muted text-sm">
				Where the two differ, this Mac&apos;s lines come first, then the other device&apos;s. Edit
				the text to what it should be.
			</p>
			{draft != null ? (
				<div className="rounded-(--radius-card) border-[0.5px] border-(--card-edge)">
					<MarkdownText initial={draft} autoFocus onChange={(t) => (textRef.current = t)} />
				</div>
			) : null}
			<div className="flex justify-end gap-1">
				<Button variant="ghost" size="regular" onClick={onCancel}>
					Cancel
				</Button>
				<Button
					variant="solid"
					intent="primary"
					size="regular"
					disabled={draft == null}
					onClick={() => onDone(textRef.current)}
				>
					Use this text
				</Button>
			</div>
		</section>
	);
};

interface TConflictEditorProps {
	path: string;
	onCancel: () => void;
	onDone: (text: string) => void;
}

/** The page or database a file of the conflict is, by its title; another file by its name */
function fileTitle(workspace: WorkspaceCx, path: string): string {
	return workspace.tree.pageTitle(ownerPath(path));
}
