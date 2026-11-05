import React from 'react';
import { IconFrame, IconHand, IconNote, IconSelect } from '@/modules/shell';

/** Between the sidebar and the canvas, so tools stay beside the thing they act on */
export const ToolRail: React.FC = () => {
	return (
		<nav
			aria-label="Tools"
			className="bg-bench border-line flex shrink-0 flex-col items-center gap-1 border-r py-2"
			data-testid="tool-rail"
			style={{ width: 'var(--size-rail)' }}
		>
			<button className="bg-control text-ink shadow-control grid place-items-center rounded-md" style={{ width: 'var(--size-tool)', height: 'var(--size-tool)' }} type="button" aria-label="Select">
				<IconSelect size={18} />
			</button>
			<button className="text-ink-2 hover:bg-hover grid place-items-center rounded-md" style={{ width: 'var(--size-tool)', height: 'var(--size-tool)' }} type="button" aria-label="Hand">
				<IconHand size={18} />
			</button>
			<button className="text-ink-2 hover:bg-hover grid place-items-center rounded-md" style={{ width: 'var(--size-tool)', height: 'var(--size-tool)' }} type="button" aria-label="Frame">
				<IconFrame size={18} />
			</button>
			<button className="text-ink-2 hover:bg-hover grid place-items-center rounded-md" style={{ width: 'var(--size-tool)', height: 'var(--size-tool)' }} type="button" aria-label="Note">
				<IconNote size={18} />
			</button>
		</nav>
	);
};
