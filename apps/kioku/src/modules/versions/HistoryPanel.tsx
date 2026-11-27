import { useFeatureState } from 'feature-react/state';
import { RotateCcw } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';
import { host, type TVersion } from '@/environment';
import { cn, relativeTime } from '@/lib';
import { pageTitle, useWorkspace } from '../workspace';
import { DiffView } from './DiffView';
import { useText } from './use-text';

/** Versions of the open page, each with what changed in it and a way to bring it back */
export const HistoryPanel: React.FC = () => {
	const workspace = useWorkspace();
	const path = useFeatureState(workspace.$openPath);
	const changes = useFeatureState(workspace.versions.$changes);
	const [versions, setVersions] = React.useState<TVersion[] | null>(null);
	const [selected, setSelected] = React.useState<string | null>(null);

	React.useEffect(() => {
		if (path == null) {
			return;
		}
		let isCurrent = true;
		void host.versions(workspace.root, path).then((list) => {
			if (isCurrent) {
				setVersions(list);
			}
		});
		return () => {
			isCurrent = false;
		};
		// Changes refresh after every save, which is when new versions appear
	}, [workspace, path, changes]);

	if (path == null) {
		return (
			<p className="text-fg-3 px-4 py-8 text-center text-xs">Open a page to see its history</p>
		);
	}
	const hasUnsaved = changes.some((c) => c.path === path);

	return (
		<div className="h-full overflow-y-auto px-2 pb-4">
			<p className="text-fg-3 px-2 pt-3 pb-2 text-xs">
				Versions of <span className="text-fg-2">{pageTitle(path)}</span>
			</p>
			{hasUnsaved ? (
				<div className="text-fg-2 mb-1 flex h-8 items-center gap-2 rounded-md px-2 text-sm">
					<span className="bg-primary size-1.5 rounded-full" />
					Now, not in a version yet
				</div>
			) : null}
			{versions != null && !versions.length ? (
				<p className="text-fg-3 px-2 py-4 text-xs">No versions yet</p>
			) : null}
			{versions?.map((version, i) => (
				<VersionRow
					key={version.id}
					path={path}
					version={version}
					previous={versions[i + 1] ?? null}
					isOpen={selected === version.id}
					onToggle={() => setSelected(selected === version.id ? null : version.id)}
				/>
			))}
		</div>
	);
};

const VersionRow: React.FC<TVersionRowProps> = (props) => {
	const { path, version, previous, isOpen, onToggle } = props;
	const workspace = useWorkspace();
	return (
		<div>
			<button
				type="button"
				onClick={onToggle}
				className={cn(
					'hover:bg-hover flex w-full flex-col rounded-md px-2 py-1.5 text-left',
					isOpen && 'bg-hover'
				)}
			>
				<span className="text-fg line-clamp-2 text-sm">{version.message}</span>
				<span className="text-2xs text-fg-3">
					{relativeTime(version.time * 1000)} · {version.author}
				</span>
			</button>
			{isOpen ? (
				<VersionDiff
					path={path}
					version={version}
					previous={previous}
					onRestore={(text) => void workspace.restore(path, text)}
				/>
			) : null}
		</div>
	);
};

interface TVersionRowProps {
	path: string;
	version: TVersion;
	previous: TVersion | null;
	isOpen: boolean;
	onToggle: () => void;
}

const VersionDiff: React.FC<TVersionDiffProps> = (props) => {
	const { path, version, previous, onRestore } = props;
	const workspace = useWorkspace();
	const after = useText(workspace.root, `${version.id}:${path}`, null);
	const before = useText(workspace.root, previous != null ? `${previous.id}:${path}` : null, null);
	if (after === undefined || before === undefined) {
		return null;
	}
	return (
		<div className="bg-card shadow-panel mx-1 mt-0.5 mb-2 overflow-hidden rounded-md">
			<div className="border-border-1 flex items-center justify-between border-b px-2 py-1">
				<span className="text-2xs text-fg-3">
					{previous == null ? 'First version' : 'Changes in this version'}
				</span>
				{after != null ? (
					<Button size="xs" onClick={() => onRestore(after)}>
						<RotateCcw />
						Restore
					</Button>
				) : null}
			</div>
			<div className="py-1.5">
				<DiffView before={before} after={after} />
			</div>
		</div>
	);
};

interface TVersionDiffProps {
	path: string;
	version: TVersion;
	previous: TVersion | null;
	onRestore: (text: string) => void;
}
