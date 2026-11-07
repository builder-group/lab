import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { useCanvasCx } from './CanvasProvider';
import { showsFirstConnectionHint } from './next-step';
import { useClearOfPointer } from './use-clear-of-pointer';

const CONNECTED_KEY = 'yadori.has-connected';

function readHasConnected(): boolean {
	try {
		return localStorage.getItem(CONNECTED_KEY) === 'true';
	} catch {
		return false;
	}
}

/** One quiet line once ever: how to connect, while a first project has nothing connected. The rest says itself as it comes up. No tour, nothing to dismiss. */
export const NextStep: React.FC = () => {
	const cx = useCanvasCx();
	const document = useFeatureState(cx.project.$document);
	const gesture = useFeatureState(cx.$gesture);
	const hint = useFeatureState(cx.$hint);
	const connect = useFeatureState(cx.$connect);
	const clearRef = useClearOfPointer();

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

	if (!showsFirstConnectionHint(document, hasConnected) || hint != null || connect != null || gesture != null) {
		return null;
	}

	return (
		<div
			className="text-ui text-ink-2 bg-canvas/85 canvas-pop pointer-events-none absolute bottom-12 left-1/2 max-w-[calc(100%-48px)] -translate-x-1/2 rounded-sm px-2 py-0.5 text-center transition-opacity [transition-duration:var(--duration-fast)]"
			data-testid="next-step"
			data-unfolds-after="hint"
			ref={clearRef}
		>
			Drag from a port to connect.
		</div>
	);
};
