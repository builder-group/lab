import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { useShellCx } from './ShellProvider';

/** The part in hand on its way to a target. Over a target, the target draws it instead, unless it's a material, which only comes to hand on arrival. */
export const DragGhost: React.FC = () => {
	const shell = useShellCx();
	const drag = useFeatureState(shell.drag.$drag);
	const isOverTarget = useFeatureState(shell.drag.$isOverTarget);

	if (drag == null || (isOverTarget && drag.definition.material == null)) {
		return null;
	}

	return (
		<div
			className="bg-ink text-on-ink text-ui pointer-events-none fixed z-50 max-w-52 truncate rounded-sm px-2 py-1 font-medium"
			data-testid="drag-ghost"
			style={{ left: drag.x + 10, top: drag.y + 10 }}
		>
			{drag.definition.name}
		</div>
	);
};
