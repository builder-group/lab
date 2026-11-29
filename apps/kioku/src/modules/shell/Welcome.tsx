import { FileInput, Folder, FolderOpen } from 'lucide-react';
import React from 'react';
import { Button, SidebarRow, Tooltip } from '@/components';
import { BUILD } from '@/lib';

export const Welcome: React.FC<TWelcomeProps> = (props) => {
	const { recent, onChoose, onImport, onOpen } = props;
	return (
		<div data-tauri-drag-region className="relative flex h-full items-center justify-center p-8">
			<div className="w-full max-w-xs">
				<h1 className="text-foreground text-2xl font-semibold">Kioku</h1>
				<Button
					variant="solid"
					intent="accent"
					size="base"
					className="mt-5 w-full"
					onClick={onChoose}
				>
					<FolderOpen />
					Open or create a workspace
				</Button>
				<Button variant="ghost" size="base" className="mt-1 w-full" onClick={onImport}>
					<FileInput />
					Import from Notion…
				</Button>
				{recent.length > 0 ? (
					<div className="mt-8 flex flex-col gap-px">
						<p className="text-muted-foreground-2 flex h-7 items-center px-2 text-xs font-medium">
							Recent
						</p>
						{recent.map((path) => (
							<Tooltip key={path} content={path} side="right">
								<SidebarRow onClick={() => onOpen(path)}>
									<Folder />
									<span className="truncate">{path.split('/').pop()}</span>
								</SidebarRow>
							</Tooltip>
						))}
					</div>
				) : null}
			</div>
			<p className="text-muted-foreground-3 absolute bottom-3 text-xs tabular-nums select-text">
				Kioku {BUILD}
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
