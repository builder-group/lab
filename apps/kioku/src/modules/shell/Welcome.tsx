import React from 'react';
import {
	Button,
	FileInputIcon,
	FolderIcon,
	FolderOpenIcon,
	SidebarRow,
	Tooltip
} from '@/components';
import { appConfig } from '@/environment';
import { BUILD } from '@/lib';

export const Welcome: React.FC<TWelcomeProps> = (props) => {
	const { recent, onChoose, onImport, onOpen } = props;
	return (
		<div data-tauri-drag-region className="relative flex h-full items-center justify-center p-8">
			<div className="w-full max-w-xs">
				<h1 className="text-base-content text-2xl font-semibold">{appConfig.name}</h1>
				<Button
					variant="solid"
					intent="primary"
					size="base"
					className="mt-5 w-full"
					onClick={onChoose}
				>
					<FolderOpenIcon />
					Open or create a workspace
				</Button>
				<Button variant="ghost" size="base" className="mt-1 w-full" onClick={onImport}>
					<FileInputIcon />
					Import from Notion…
				</Button>
				{recent.length > 0 ? (
					<div className="mt-8 flex flex-col gap-px">
						<p className="text-subtle flex h-7 items-center px-2 text-xs font-medium">Recent</p>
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
	/** Creates a workspace to import from Notion into */
	onImport: () => void;
	onOpen: (path: string) => void;
}
