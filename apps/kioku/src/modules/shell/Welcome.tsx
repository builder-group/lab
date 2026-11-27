import { FolderOpen } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';

export const Welcome: React.FC<TWelcomeProps> = (props) => {
	const { recent, error, onChoose, onOpen } = props;
	return (
		<div data-tauri-drag-region className="flex h-full items-center justify-center p-8">
			<div className="w-full max-w-sm">
				<h1 className="text-fg text-2xl font-semibold tracking-[-0.03em]">Kioku</h1>
				<p className="text-fg-2 mt-2 text-sm leading-relaxed">
					Notes, journal and databases as plain files in a folder you own. Every change is versioned
					with git, works offline, and syncs when you are online.
				</p>
				<Button variant="primary" size="md" className="mt-6 w-full" onClick={onChoose}>
					<FolderOpen />
					Open or create a workspace
				</Button>
				<p className="text-fg-3 mt-2 text-xs">
					Pick an empty folder to start fresh, or a folder of Markdown notes to bring them in.
				</p>
				{error != null ? (
					<p className="bg-danger/10 text-danger mt-4 rounded-md px-3 py-2 text-xs">{error}</p>
				) : null}
				{recent.length > 0 ? (
					<div className="mt-8">
						<p className="text-fg-3 mb-1 px-2 text-xs">Recent</p>
						{recent.map((path) => (
							<button
								key={path}
								type="button"
								onClick={() => onOpen(path)}
								className="hover:bg-hover flex w-full flex-col rounded-md px-2 py-1.5 text-left"
							>
								<span className="text-fg text-sm">{path.split('/').pop()}</span>
								<span className="text-2xs text-fg-3 truncate">{path}</span>
							</button>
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
	onOpen: (path: string) => void;
}
