import React from 'react';
import { RecoveryNotice } from './RecoveryNotice';
import type { ProjectCx } from './ProjectCx';

const ProjectCxContext = React.createContext<ProjectCx | null>(null);

export const ProjectProvider: React.FC<TProjectProviderProps> = (props) => {
	const { cx, children } = props;

	React.useEffect(() => cx.mount(), [cx]);

	return (
		<ProjectCxContext value={cx}>
			{children}
			{cx.recovery != null && <RecoveryNotice cx={cx.recovery} />}
		</ProjectCxContext>
	);
};

interface TProjectProviderProps {
	cx: ProjectCx;
	children: React.ReactNode;
}

export function useProjectCx(): ProjectCx {
	const cx = React.use(ProjectCxContext);
	if (cx == null) {
		throw new Error('useProjectCx needs a ProjectProvider');
	}
	return cx;
}
