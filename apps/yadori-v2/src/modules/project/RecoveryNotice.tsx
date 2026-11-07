import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { RecoveryCx } from './RecoveryCx';

/** Offers what was left unsaved when the app last went, one at a time, and stays out of the way until answered */
export const RecoveryNotice: React.FC<{ cx: RecoveryCx }> = ({ cx }) => {
	const offers = useFeatureState(cx.$offers);
	const offer = offers[0];
	if (offer == null) {
		return null;
	}
	const time = new Date(offer.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	return (
		<div className="pointer-events-none fixed inset-x-0 top-12 z-50 flex justify-center" role="status" data-testid="recovery-notice">
			<div className="border-line bg-panel text-ink pointer-events-auto flex max-w-140 items-center gap-3 rounded-lg border px-3 py-2 text-xs shadow-md">
				<span>
					<span className="font-medium">{offer.name}</span> has unsaved changes from {time}.
				</span>
				<button
					type="button"
					className="shrink-0 rounded px-2 py-0.5 font-medium hover:bg-hover"
					onClick={() => {
						void cx.restore(offer.id);
					}}
					data-testid="recovery-restore"
				>
					Restore
				</button>
				<button
					type="button"
					className="text-ink-2 shrink-0 rounded px-2 py-0.5 hover:bg-hover"
					onClick={() => {
						void cx.discard(offer.id);
					}}
					data-testid="recovery-discard"
				>
					Discard
				</button>
			</div>
		</div>
	);
};
