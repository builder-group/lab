import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { hintTexts, type THintId } from './HintsCx';
import type { StudioCx } from './StudioCx';
import { useAnchorRects, type TAnchorRect } from './use-anchor-rects';

/**
 * Draws the open first-run hint beside the element that marks where its step is (`data-hint-anchor`): an empty
 * marble track, the Film switch. It waits while its anchor is out of view, while Quick Help is on, while work is in
 * progress and while an error shows. A finished notice doesn't hold it back: after Build Entire Track its report stays
 * until closed, and the next step, Film, shows beside it at the title bar, away from the notice.
 */
export const HintLayer: React.FC<THintLayerProps> = (props) => {
	const { cx } = props;
	const open = useFeatureState(cx.hints.$open);
	const isQuickHelpOn = useFeatureState(cx.$quickHelp);
	const notice = useFeatureState(cx.$notice);
	// A sheet, an alert or the palette asks for the window's attention, and a hint waits for it to go
	const isClosing = useFeatureState(cx.$closePrompt) != null;
	const isConfirming = useFeatureState(cx.$confirmPrompt) != null;
	const isExporting = useFeatureState(cx.filmExport.$isSheetOpen);
	const isImporting = useFeatureState(cx.sources.$midiImport) != null;
	const isSearching = useFeatureState(cx.$paletteOpen);
	const isNoticeBusy = notice != null && (notice.progress != null || notice.tone === 'error');
	const isActive = open != null && !isQuickHelpOn && !isNoticeBusy && !isClosing && !isConfirming && !isExporting && !isImporting && !isSearching;
	const anchor = useAnchorRects(isActive ? 'data-hint-anchor' : null, open ?? undefined)[0];

	React.useEffect(() => {
		if (isActive && anchor != null) cx.hints.markSeen(open);
	}, [cx, open, isActive, anchor]);

	if (!isActive || anchor == null) return null;
	return <HintPopover id={open} anchor={anchor} />;
};

interface THintLayerProps {
	cx: StudioCx;
}

/** Nothing to dismiss: it goes by itself once its step is done */
const HintPopover: React.FC<{ id: THintId; anchor: TAnchorRect }> = (props) => {
	const { id, anchor } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [width, setWidth] = React.useState(0);
	const side = hintSides[id];

	React.useLayoutEffect(() => {
		setWidth(ref.current?.offsetWidth ?? 0);
	}, [id]);

	const centerX = anchor.left + anchor.width / 2;
	let style: React.CSSProperties;
	let caret: React.CSSProperties;
	if (side === 'right') {
		style = { left: anchor.right + 10, top: anchor.top + anchor.height / 2, transform: 'translateY(-50%)' };
		caret = {};
	} else {
		// Kept inside the window and clear of the sidebar and the tools, which it would cover; the caret still points at the anchor when it's over it
		const clear = (document.querySelector('.mm-tool-rail')?.getBoundingClientRect().right ?? 0) + 8;
		const left = Math.min(Math.max(centerX - width / 2, clear, 8), window.innerWidth - width - 8);
		style = side === 'above' ? { left, top: anchor.top - 12, transform: 'translateY(-100%)' } : { left, top: anchor.bottom + 10 };
		caret = centerX > left + 8 ? { left: centerX - left } : { display: 'none' };
	}

	return (
		<div ref={ref} className="mm-first-hint" data-side={side} style={style} role="note">
			<span className="mm-first-hint-caret" style={caret} aria-hidden />
			<span className="mm-first-hint-dot" aria-hidden />
			<span>{hintTexts[id]}</span>
		</div>
	);
};

const hintSides: Record<THintId, 'right' | 'above' | 'below'> = { tap: 'right', film: 'below' };
