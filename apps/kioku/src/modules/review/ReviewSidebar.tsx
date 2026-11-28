import React from 'react';
import { Button } from '@/components';
import { ChangesView } from './ChangesView';
import { HistoryView } from './HistoryView';

/** The sidebar in its Changes mode: Changes and History side by side like VS Code's source control and Timeline */
export const ReviewSidebar: React.FC<TReviewSidebarProps> = (props) => {
	const { view, onView } = props;
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div role="tablist" className="flex shrink-0 items-center gap-0.5 px-2 pb-2">
				<Button
					role="tab"
					variant="ghost"
					size="xs"
					aria-selected={view === 'changes'}
					data-selected={view === 'changes' ? '' : undefined}
					onClick={() => onView('changes')}
				>
					Changes
				</Button>
				<Button
					role="tab"
					variant="ghost"
					size="xs"
					aria-selected={view === 'history'}
					data-selected={view === 'history' ? '' : undefined}
					onClick={() => onView('history')}
				>
					History
				</Button>
			</div>
			{view === 'changes' ? <ChangesView /> : <HistoryView />}
		</div>
	);
};

interface TReviewSidebarProps {
	view: 'changes' | 'history';
	onView: (view: 'changes' | 'history') => void;
}
