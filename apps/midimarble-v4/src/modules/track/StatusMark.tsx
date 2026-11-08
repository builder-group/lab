import React from 'react';
import { createPortal } from 'react-dom';
import type { TTimingStatus } from './timing-status';

/** An action in a status popover, such as Fix or Move Release Earlier */
export interface TStatusAction {
	label: string;
	title?: string;
	run: () => void;
}

/** What a status mark says: its tone and name, what's wrong and why in a sentence, and what to do about it */
export interface TMarkStatus {
	tone: TTimingStatus['tone'];
	label: string;
	words: string | null;
	actions: TStatusAction[];
	/** Whether the mark opens a popover: only when there's more to say than its color, so On Time is just the mark */
	hasDetails: boolean;
	/** A tip, drawn as the amber triangle Layers shows for the same tip */
	isTip?: boolean | undefined;
}

/**
 * A status as the mark shows it, from the words of a timing status: a popover for anything that needs attention or has
 * something to do, and for On Time to confirm it; what's open or waiting says so in its tooltip
 */
export function markStatus(status: TTimingStatus, actions: TStatusAction[] = []): TMarkStatus {
	const words = status.detail ?? null;
	const hasDetails = actions.length > 0 || (status.tone !== 'neutral' && words != null);
	return { tone: status.tone, label: status.label, words, actions, hasDetails, isTip: status.isTip };
}

/**
 * The status mark, one look wherever it sits: the bar's end and the inspector header. The shapes and colors of the notes
 * in the timeline; a click opens what's wrong
 */
export const StatusMark: React.FC<TStatusMarkProps> = (props) => {
	const { status, isOpen, onToggle, pulsedAt = 0, markRef } = props;
	// A new problem anywhere: a ring in the problem colors goes out from the mark once, whatever this note's own status
	const isPulsing = pulsedAt > 0;
	const title = status.words != null ? `${status.label}: ${status.words}` : status.label;
	// Nothing more to say than its color: just the mark, its words in the tooltip
	if (!status.hasDetails) {
		return (
			<span key={isPulsing ? pulsedAt : 'still'} className="mm-bar-mark" data-tone={status.tone} data-pulse={isPulsing} role="img" aria-label={title} title={title}>
				<StatusGlyph tone={status.tone} isTip={status.isTip === true} />
			</span>
		);
	}
	return (
		<button ref={markRef} key={isPulsing ? pulsedAt : 'still'} className="mm-bar-mark" data-tone={status.tone} data-open={isOpen} data-pulse={isPulsing} aria-label={title} aria-haspopup="dialog" aria-expanded={isOpen} onClick={onToggle} title={isOpen ? undefined : title} type="button">
			<StatusGlyph tone={status.tone} isTip={status.isTip === true} />
		</button>
	);
};

interface TStatusMarkProps {
	status: TMarkStatus;
	isOpen: boolean;
	onToggle: () => void;
	/** When the bar last pulsed for a new problem, 0 for never */
	pulsedAt?: number;
	markRef?: React.Ref<HTMLButtonElement>;
}

export function toneColor(tone: TTimingStatus['tone']): string {
	return tone === 'good' ? 'var(--good)' : tone === 'warn' ? 'var(--warn)' : tone === 'bad' ? 'var(--bad)' : 'var(--text-tertiary)';
}

/**
 * A filled circle in the status color, with "!" for a Problem, like a macOS status light, so a red one never reads as
 * Stop or Record above the transport; Xcode's amber triangle for a tip; a hollow ring for what's open. Two tiers, like
 * Xcode's errors and warnings: a Problem breaks a note or the film, a tip can be ignored. The timeline keeps its
 * keyframe shapes
 */
export const StatusGlyph: React.FC<{ tone: TTimingStatus['tone']; isTip?: boolean; size?: number }> = (props) => {
	const { tone, isTip = false, size = 14 } = props;
	return (
		<svg width={size} height={size} viewBox="-7 -7 14 14" aria-hidden>
			<StatusGlyphShape tone={tone} isTip={isTip} />
		</svg>
	);
};

/**
 * The status glyph's shapes centered on the origin in a 14 unit box, for an SVG of its own or the wall's. `outline` rings
 * it in that color, so it stands apart from the pieces under it
 */
export const StatusGlyphShape: React.FC<{ tone: TTimingStatus['tone']; isTip?: boolean; outline?: string }> = (props) => {
	const { tone, outline } = props;
	// Amber only ever means a tip, so nothing amber reads as a Problem
	const isTip = props.isTip === true || tone === 'warn';
	const color = toneColor(isTip ? 'warn' : tone);
	if (isTip) {
		// An amber triangle with !, set low where it is widest
		return (
			<>
				<path d="M 0 -5.6 L 6.2 5 L -6.2 5 Z" fill={color} stroke={outline ?? color} strokeWidth={outline != null ? 1.5 : 1} strokeLinejoin="round" />
				<path d="M 0 -1.6 L 0 1.3 M 0 3.2 L 0 3.3" stroke="white" strokeWidth={1.6} strokeLinecap="round" />
			</>
		);
	}
	return (
		<>
			{tone === 'neutral' ? <circle r={4.4} fill="none" stroke={color} strokeWidth={1.3} /> : <circle r={tone === 'good' ? 4.5 : 6} fill={color} stroke={outline} strokeWidth={outline != null ? 1.5 : undefined} />}
			{tone === 'bad' ? <path d="M 0 -3.3 L 0 0.9 M 0 3.1 L 0 3.2" stroke="white" strokeWidth={1.7} strokeLinecap="round" /> : null}
		</>
	);
};

/**
 * The status mark's popover: what's wrong, why, and what to do, like Blender's report popover, its arrow on the mark like
 * a macOS popover's. Where it sits is its host's: above the bar's end, below the inspector header's mark
 */
export const StatusDetails: React.FC<TStatusDetailsProps> = (props) => {
	const { status, onAction, side = 'above', style, ref } = props;
	return (
		<div ref={ref} className="mm-menu mm-bar-details" data-side={side} style={style} role="dialog" aria-label={status.label}>
			<span className="mm-bar-details-arrow" aria-hidden />
			<div className="mm-bar-details-title" style={{ color: status.tone === 'neutral' ? undefined : toneColor(status.tone) }}>
				<StatusGlyph tone={status.tone} isTip={status.isTip === true} />
				{status.label}
			</div>
			{status.words != null ? <p className="mm-bar-details-words">{status.words}</p> : null}
			{status.actions.length > 0 ? (
				<div className="mm-bar-details-actions">
					{status.actions.map((action, index) => (
						<button
							key={action.label}
							className="mm-notice-action"
							// What to do first, like a dialog's default button; the rest go elsewhere
							data-variant={index === 0 && status.tone !== 'neutral' ? 'primary' : undefined}
							onClick={() => {
								onAction();
								action.run();
							}}
							title={action.title}
							type="button"
						>
							{action.label}
						</button>
					))}
				</div>
			) : null}
		</div>
	);
};

interface TStatusDetailsProps {
	ref?: React.Ref<HTMLDivElement>;
	status: TMarkStatus;
	/** Called before an action runs, to close the popover */
	onAction: () => void;
	/** Which side of the mark it opens on; its arrow points back at the mark */
	side?: 'above' | 'below';
	style?: React.CSSProperties;
}

/**
 * The status in the inspector header: the bar's mark, small on the header's right, whose click opens the same popover
 * below it. It replaces a status pill and a Fix wand, as a status light does in macOS: Fix and the other fixes are
 * the popover's actions. The popover floats over the window, so the inspector's scrolling never clips it
 */
export const InspectorStatus: React.FC<TInspectorStatusProps> = (props) => {
	const { status, subject } = props;
	// Open for one subject only, so selecting something else closes it
	const [openFor, setOpenFor] = React.useState<string | null>(null);
	const [anchor, setAnchor] = React.useState<{ right: number; top: number } | null>(null);
	const markRef = React.useRef<HTMLButtonElement>(null);
	const popoverRef = React.useRef<HTMLDivElement>(null);
	const isOpen = openFor === subject && status.hasDetails;
	const close = React.useCallback(() => setOpenFor(null), []);

	function toggle(): void {
		const rect = markRef.current?.getBoundingClientRect();
		if (isOpen || rect == null) {
			close();
			return;
		}
		setAnchor({ right: rect.right, top: rect.bottom });
		setOpenFor(subject);
	}

	// A press anywhere else or Escape closes it, as a macOS popover does
	React.useEffect(() => {
		if (!isOpen) return;
		function onPointerDown(event: PointerEvent): void {
			const target = event.target as Node | null;
			if (target != null && (popoverRef.current?.contains(target) === true || markRef.current?.contains(target) === true)) return;
			close();
		}
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.stopPropagation();
			close();
		}
		// It floats where the mark was, so scrolling the inspector or resizing the window closes it rather than leave it behind
		window.addEventListener('pointerdown', onPointerDown, true);
		window.addEventListener('keydown', onKeyDown, true);
		window.addEventListener('scroll', close, true);
		window.addEventListener('resize', close);
		return () => {
			window.removeEventListener('pointerdown', onPointerDown, true);
			window.removeEventListener('keydown', onKeyDown, true);
			window.removeEventListener('scroll', close, true);
			window.removeEventListener('resize', close);
		};
	}, [isOpen, close]);

	return (
		<>
			<StatusMark status={status} isOpen={isOpen} onToggle={toggle} markRef={markRef} />
			{isOpen && anchor != null
				? createPortal(
						// Its right edge 5 px past the mark's, so the arrow, 18 px in, points at the mark's middle as on the bar
						<StatusDetails ref={popoverRef} status={status} side="below" onAction={close} style={{ position: 'fixed', top: anchor.top + 10, left: 'auto', bottom: 'auto', right: Math.max(8, window.innerWidth - anchor.right - 5) }} />,
						document.body
					)
				: null}
		</>
	);
};

interface TInspectorStatusProps {
	status: TMarkStatus;
	/** What the status is about, such as a piece id: the popover stays open only while it is the same */
	subject: string;
}
