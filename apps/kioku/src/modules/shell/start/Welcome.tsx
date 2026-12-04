import React from 'react';
import {
	Button,
	CompassIcon,
	FileInputIcon,
	FolderIcon,
	FolderOpenIcon,
	LogoIcon,
	SidebarRow,
	Tooltip
} from '@/components';
import { appConfig } from '@/environment';
import { BUILD } from '@/lib';

/**
 * The open screen. On the first start, with no workspace opened yet, the sample workspace leads, since a tour is
 * the quickest way in; once there are recent workspaces, opening one does.
 */
export const Welcome: React.FC<TWelcomeProps> = (props) => {
	const { recent, onChoose, onNewSample, onImport, onOpen } = props;
	const isFirstStart = recent.length === 0;
	const open = (
		<Button
			key="open"
			variant={isFirstStart ? 'ghost' : 'solid'}
			intent={isFirstStart ? undefined : 'primary'}
			size="base"
			className="w-full"
			onClick={onChoose}
		>
			<FolderOpenIcon />
			Open or create a workspace
		</Button>
	);
	const sample = (
		<Button
			key="sample"
			variant={isFirstStart ? 'solid' : 'ghost'}
			intent={isFirstStart ? 'primary' : undefined}
			size="base"
			className="w-full"
			onClick={onNewSample}
		>
			<CompassIcon />
			New sample workspace…
		</Button>
	);
	return (
		<div data-tauri-drag-region className="relative flex h-full items-center justify-center p-8">
			<div className="w-full max-w-xs">
				<h1 className="text-base-content flex items-center gap-2 text-2xl font-semibold">
					<LogoIcon size={28} />
					{appConfig.name}
				</h1>
				<div className="mt-5 flex flex-col gap-1">
					{isFirstStart ? [sample, open] : [open, sample]}
					<Button variant="ghost" size="base" className="w-full" onClick={onImport}>
						<FileInputIcon />
						Import from Notion…
					</Button>
				</div>
				{recent.length > 0 ? (
					<div className="mt-8 flex flex-col gap-px">
						<p className="text-subtle flex h-(--h-row) items-center px-2 text-xs font-medium">
							Recent
						</p>
						{recent.map((path) => (
							<Tooltip key={path} content={path} side="right">
								<SidebarRow onClick={() => onOpen(path)}>
									<FolderIcon />
									<span className="truncate">{path.split('/').pop()}</span>
								</SidebarRow>
							</Tooltip>
						))}
					</div>
				) : null}
			</div>
			<p className="text-faint absolute bottom-3 text-xs tabular-nums select-text">
				{appConfig.name} {BUILD}
			</p>
		</div>
	);
};

interface TWelcomeProps {
	recent: string[];
	onChoose: () => void;
	/** Makes a new workspace from the example, the tour of Kioku */
	onNewSample: () => void;
	/** Creates a workspace to import from Notion into */
	onImport: () => void;
	onOpen: (path: string) => void;
}
