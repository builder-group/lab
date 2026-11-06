import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { checkCounts } from '@/modules/checks/check-groups';
import { findingView } from '@/modules/inspector/analysis-fields';
import { projectWideConditionIds } from '@/modules/inspector/Conditions';
import { useShellCx } from '@/modules/shell';
import { useCanvasCx } from './CanvasProvider';
import { firstConnectionHint, NEXT_STEP_WORDS, nextStep } from './next-step';
import { useClearOfPointer } from './use-clear-of-pointer';

const SEEN_CHECKS_KEY = 'yadori.seen-checks';
const CONNECTED_KEY = 'yadori.has-connected';

function readHasConnected(): boolean {
	try {
		return localStorage.getItem(CONNECTED_KEY) === 'true';
	} catch {
		return false;
	}
}

function readSeenChecks(): boolean {
	try {
		return localStorage.getItem(SEEN_CHECKS_KEY) === 'true';
	} catch {
		return false;
	}
}

/**
 * One quiet line above the tray while a new project is being started. It reads what's on the
 * canvas, so it moves on as soon as the thing is done, and with the job done it's gone. No tour, nothing to dismiss.
 */
export const NextStep: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const document = useFeatureState(cx.project.$document);
	const analysis = useFeatureState(cx.project.$analysis);
	const packs = useFeatureState(cx.project.$catalog);
	const panel = useFeatureState(shell.$rightPanel);
	const gesture = useFeatureState(cx.$gesture);
	const hint = useFeatureState(cx.$hint);
	const connect = useFeatureState(cx.$connect);
	const [hasSeenChecks, setHasSeenChecks] = React.useState(readSeenChecks);
	const clearRef = useClearOfPointer();

	const isChecksOpen = panel?.kind === 'checks';
	React.useEffect(() => {
		if (isChecksOpen && !hasSeenChecks) {
			setHasSeenChecks(true);
			try {
				localStorage.setItem(SEEN_CHECKS_KEY, 'true');
			} catch {
				// A private window can refuse storage, and the line comes back in the next one
			}
		}
	}, [isChecksOpen, hasSeenChecks]);

	const hasAddPanel = useFeatureState(shell.$appearance).adding === 'panel';
	const [hasConnected, setHasConnected] = React.useState(readHasConnected);
	const connections = Object.keys(document.runs).length + Object.keys(document.joints).length;
	React.useEffect(() => {
		if (connections > 0 && !hasConnected) {
			setHasConnected(true);
			try {
				localStorage.setItem(CONNECTED_KEY, 'true');
			} catch {
				// A private window can refuse storage, and the line comes back in the next one
			}
		}
	}, [connections, hasConnected]);

	const { questions } = React.useMemo(() => checkCounts((analysis?.findings ?? []).map(findingView), projectWideConditionIds(packs)), [analysis, packs]);
	const step = hasAddPanel ? (firstConnectionHint(document, hasConnected) ? 'first-connection' : null) : nextStep(document, questions, hasSeenChecks);
	if (step == null || hint != null || connect != null || gesture != null) {
		return null;
	}

	return (
		<div
			className="text-ui text-ink-2 bg-canvas/85 canvas-pop pointer-events-none absolute left-1/2 max-w-[calc(100%-48px)] -translate-x-1/2 rounded-sm px-2 py-0.5 text-center transition-opacity [transition-duration:var(--duration-fast)]"
			style={{ bottom: hasAddPanel ? 18 : 76 }}
			data-step={step}
			data-testid="next-step"
			ref={clearRef}
		>
			{NEXT_STEP_WORDS[step]}
		</div>
	);
};
