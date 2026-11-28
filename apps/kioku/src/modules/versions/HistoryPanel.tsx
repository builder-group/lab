import { useFeatureState } from 'feature-react/state';
import { RotateCcw } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';
import { host, type TVersion } from '@/environment';
import { cn, relativeTime } from '@/lib';
import { useWorkspace } from '../workspace';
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
			<p className="text-muted-foreground-2 px-4 py-10 text-center text-sm">
				Open a page to see its history
			</p>
		);
	}
	const hasUnsaved = changes.some((c) => c.path === path);

	return (
		<div className="flex h-full flex-col gap-px overflow-y-auto px-2 pb-4">
			{hasUnsaved ? (
				<div className="text-muted-foreground-1 flex h-8 shrink-0 items-center gap-2 px-2 text-sm">
					<span className="bg-primary size-1.5 rounded-full" />
					Not in a version yet
				</div>
			) : null}
			{versions != null && !versions.length ? (
				<p className="text-muted-foreground-2 px-2 py-10 text-center text-sm">No versions yet</p>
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
		// The open version's Restore sits at the end of its row, see VersionDiff
		<div className="relative">
			<button
				type="button"
				onClick={onToggle}
				className={cn(
					'hover:bg-secondary flex w-full shrink-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors duration-100',
					isOpen && 'bg-secondary pr-24'
				)}
			>
				<span className="text-foreground line-clamp-2 text-sm leading-snug">{version.message}</span>
				<span className="text-2xs text-muted-foreground-2">
					{relativeTime(version.time * 1000)} ·{' '}
					{version.agents.length > 0
						? `suggested by ${version.agents.join(', ')}, kept by you`
						: version.author}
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
		<>
			{after != null ? (
				<Button
					size="xs"
					variant="solid"
					className="absolute top-1.5 right-1.5"
					onClick={() => onRestore(after)}
				>
					<RotateCcw />
					Restore
				</Button>
			) : null}
			<div className="bg-card shadow-card mx-1 mt-0.5 mb-2 overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-hairline) py-1.5">
				<DiffView before={before} after={after} />
			</div>
		</>
	);
};

interface TVersionDiffProps {
	path: string;
	version: TVersion;
	previous: TVersion | null;
	onRestore: (text: string) => void;
}
