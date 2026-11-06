import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import type { McpCx } from './McpCx';

/** Says what an agent is doing and what it just did, with one Undo for its last edit. Nothing shows when nothing happens. */
export const AgentPill: React.FC<TAgentPillProps> = (props) => {
	const { cx } = props;
	const activity = useFeatureState(cx.$activity);
	const lastEdit = useFeatureState(cx.$lastEdit);
	const notice = useFeatureState(cx.$notice);

	const line = activity != null ? { who: activity.client, words: activity.label } : lastEdit != null ? { who: lastEdit.client, words: lastEdit.label } : null;
	if (line == null && notice == null) {
		return null;
	}

	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-10 z-50 flex flex-col items-center gap-2" role="status" aria-live="polite" data-testid="agent-pill">
			{notice != null && (
				<div className={cn(PANEL, 'pointer-events-auto max-w-120 rounded-lg px-3 py-1.5', notice.isError ? 'text-[var(--color-error,#cf2e1c)]' : 'text-ink')}>{notice.text}</div>
			)}
			{line != null && (
				<div className={cn(PANEL, 'text-ink pointer-events-auto flex max-w-120 items-center gap-2 rounded-full py-1 pr-1 pl-3')}>
					<span className={cn('size-1.5 shrink-0 rounded-full bg-[var(--color-accent,#2b62f0)]', activity != null && 'motion-safe:animate-pulse')} aria-hidden />
					<span className="truncate py-0.5">
						<span className="font-medium">{line.who}</span>
						<span className="text-[var(--color-ink-2,#6b6b66)]"> {line.words}</span>
					</span>
					{activity == null && lastEdit != null ? (
						<button
							type="button"
							className="shrink-0 rounded-full px-2 py-0.5 font-medium hover:bg-[var(--color-hover,#f4f4f2)]"
							onClick={() => {
								cx.undoLastEdit();
							}}
							data-testid="agent-undo"
						>
							Undo
						</button>
					) : (
						<span className="w-1" aria-hidden />
					)}
				</div>
			)}
		</div>
	);
};

interface TAgentPillProps {
	cx: McpCx;
}

const PANEL = 'border-line border bg-[var(--color-panel,#ffffff)] text-xs shadow-md';
