import { FileInput, Folder, FolderOpen } from 'lucide-react';
import React from 'react';
import { Button, SidebarRow, Tooltip } from '@/components';

export const Welcome: React.FC<TWelcomeProps> = (props) => {
	const { recent, error, onChoose, onImport, onOpen } = props;
	return (
		<div data-tauri-drag-region className="flex h-full items-center justify-center p-8">
			<div className="w-full max-w-xs">
				<h1 className="text-fg text-2xl font-semibold">Kioku</h1>
				<Button variant="primary" size="base" className="mt-5 w-full" onClick={onChoose}>
					<FolderOpen />
					Open or create a workspace
				</Button>
				<Button variant="ghost" size="base" className="mt-1 w-full" onClick={onImport}>
					<FileInput />
					Import from Notion…
				</Button>
				{error != null ? (
					<p className="bg-danger-soft text-danger mt-3 rounded-md px-2.5 py-2 text-xs">{error}</p>
				) : null}
				{recent.length > 0 ? (
					<div className="mt-8 flex flex-col gap-px">
						<p className="text-muted-2 flex h-7 items-center px-2 text-xs font-medium">Recent</p>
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
		</div>
	);
};

interface TWelcomeProps {
	recent: string[];
	error: string | null;
	onChoose: () => void;
	/** Creates a workspace from a Notion export */
	onImport: () => void;
	onOpen: (path: string) => void;
}
