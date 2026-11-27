import { useFeatureState } from 'feature-react/state';
import { ChevronRight, FileMinus, FilePen, FilePlus } from 'lucide-react';
import React from 'react';
import { Button, Kbd } from '@/components';
import type { TChange } from '@/environment';
import { cn } from '@/lib';
import { pageTitle, parentPath, useWorkspace } from '../workspace';
import { ChangeDiff } from './ChangeDiff';
import { describeChanges } from './describe-changes';

/** Everything that changed since the last version: outside changes to review, then your own edits */
export const ChangesPanel: React.FC = () => {
	const workspace = useWorkspace();
	const { versions } = workspace;
	const outside = useFeatureState(versions.$outside);
	const yours = useFeatureState(versions.$yours);
	const autoSave = useFeatureState(versions.$autoSave);
	const [message, setMessage] = React.useState('');
	const [isSaving, setIsSaving] = React.useState(false);

	const save = async (): Promise<void> => {
		setIsSaving(true);
		try {
			await versions.save(message);
			setMessage('');
		} finally {
			setIsSaving(false);
		}
	};

	const isEmpty = !outside.length && !yours.length;
	return (
		<div className="flex h-full flex-col">
			<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
				{isEmpty ? (
					<div className="px-2 py-8 text-center">
						<p className="text-fg text-sm">Everything is saved</p>
						<p className="text-fg-3 mt-1 text-xs">Your pages match the latest version</p>
					</div>
				) : null}

				{outside.length > 0 ? (
					<section className="mb-4">
						<SectionHeader
							title="Needs your review"
							hint="Changed outside Kioku, for example by an agent"
							tone="attention"
							action={
								outside.length > 1 ? (
									<Button size="xs" onClick={() => void versions.keep(outside.map((c) => c.path))}>
										Keep all
									</Button>
								) : null
							}
						/>
						{outside.map((change) => (
							<ChangeRow key={change.path} change={change} isOutside />
						))}
					</section>
				) : null}

				{yours.length > 0 ? (
					<section>
						<SectionHeader title="Your edits" hint="Saved on this Mac, not in a version yet" />
						{yours.map((change) => (
							<ChangeRow key={change.path} change={change} />
						))}
					</section>
				) : null}
			</div>

			<div className="border-border-1 border-t p-3">
				<textarea
					value={message}
					onChange={(e) => setMessage(e.target.value)}
					placeholder={yours.length > 0 ? describeChanges(yours) : 'Describe this version'}
					rows={2}
					disabled={!yours.length}
					className="bg-card text-fg shadow-panel placeholder:text-fg-3 focus:ring-primary/30 w-full resize-none rounded-md px-2.5 py-2 text-sm outline-none focus:ring-2 disabled:opacity-50"
				/>
				<Button
					variant="primary"
					size="md"
					className="mt-2 w-full"
					disabled={!yours.length || isSaving}
					onClick={() => void save()}
				>
					Save version
					<Kbd className="text-on-primary/70 shadow-[inset_0_0_0_0.5px_rgb(255_255_255/0.35)]">
						⌘S
					</Kbd>
				</Button>
				{outside.length > 0 && yours.length > 0 ? (
					<p className="text-fg-3 mt-2 text-xs">
						Changes waiting for review stay out of the version
					</p>
				) : null}
				<label className="text-fg-2 mt-3 flex items-center gap-2 text-xs">
					<input
						type="checkbox"
						checked={autoSave}
						onChange={(e) => versions.setAutoSave(e.target.checked)}
						className="accent-primary"
					/>
					Save a version when I pause for 2 minutes
				</label>
			</div>
		</div>
	);
};

const SectionHeader: React.FC<TSectionHeaderProps> = (props) => {
	const { title, hint, tone, action } = props;
	return (
		<div className="flex items-start gap-2 px-2 pt-3 pb-1.5">
			<div className="min-w-0 flex-1">
				<h3
					className={cn(
						'flex items-center gap-1.5 text-xs font-semibold',
						tone === 'attention' ? 'text-attention' : 'text-fg'
					)}
				>
					{tone === 'attention' ? <span className="bg-attention size-1.5 rounded-full" /> : null}
					{title}
				</h3>
				<p className="text-2xs text-fg-3">{hint}</p>
			</div>
			{action}
		</div>
	);
};

interface TSectionHeaderProps {
	title: string;
	hint: string;
	tone?: 'attention';
	action?: React.ReactNode;
}

export const ChangeRow: React.FC<TChangeRowProps> = (props) => {
	const { change, isOutside = false } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(isOutside);
	const Icon =
		change.state === 'added' ? FilePlus : change.state === 'deleted' ? FileMinus : FilePen;
	const folder = parentPath(change.path);
	const canOpen = change.state !== 'deleted' && change.path.endsWith('.md');

	return (
		<div className="rounded-md">
			<div className="group hover:bg-hover flex h-8 items-center gap-1.5 rounded-md px-1.5">
				<button
					type="button"
					className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
					onClick={() => setIsOpen(!isOpen)}
				>
					<ChevronRight
						className={cn(
							'text-fg-3 size-3.5 shrink-0 transition-transform',
							isOpen && 'rotate-90'
						)}
					/>
					<Icon className="text-fg-3 size-3.5 shrink-0" />
					<span className="text-fg truncate text-sm">{pageTitle(change.path)}</span>
					{folder !== '' ? <span className="text-fg-3 truncate text-xs">{folder}</span> : null}
				</button>
				{canOpen ? (
					<Button
						size="xs"
						className="hidden group-hover:inline-flex"
						onClick={() => workspace.open(change.path)}
					>
						Open
					</Button>
				) : null}
				{!isOutside ? (
					<Button
						size="xs"
						className="hidden group-hover:inline-flex"
						onClick={() => void workspace.revert(change.path)}
					>
						Revert
					</Button>
				) : null}
				{isOutside ? (
					<>
						<Button size="xs" onClick={() => void workspace.undo(change.path)}>
							Undo
						</Button>
						<Button
							size="xs"
							variant="secondary"
							onClick={() => void workspace.versions.keep([change.path])}
						>
							Keep
						</Button>
					</>
				) : null}
			</div>
			{isOpen ? (
				<div className="bg-card shadow-panel mx-1.5 mt-0.5 mb-2 overflow-hidden rounded-md py-1.5">
					<ChangeDiff root={workspace.root} change={change} />
				</div>
			) : null}
		</div>
	);
};

interface TChangeRowProps {
	change: TChange;
	isOutside?: boolean;
}
