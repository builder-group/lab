import React from 'react';
import type { WorkspaceCx } from './WorkspaceCx';

const WorkspaceContext = React.createContext<WorkspaceCx | null>(null);

export const WorkspaceProvider: React.FC<TWorkspaceProviderProps> = (props) => {
	const { workspace, children } = props;
	React.useEffect(() => workspace.mount(), [workspace]);
	return <WorkspaceContext value={workspace}>{children}</WorkspaceContext>;
};

interface TWorkspaceProviderProps {
	workspace: WorkspaceCx;
	children: React.ReactNode;
}

export function useWorkspace(): WorkspaceCx {
	const workspace = React.use(WorkspaceContext);
	if (workspace == null) {
		throw new Error('useWorkspace needs a WorkspaceProvider');
	}
	return workspace;
}
