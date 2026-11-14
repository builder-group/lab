import { useFeatureState } from 'feature-react/state';
import { ChevronDown, ChevronFirst, ChevronLast, LoaderCircle, Minus, Ellipsis, Pause, Play, Plus, Repeat, SkipBack } from 'lucide-react';
import React from 'react';
import { MenuButton, openContextMenu, type TMenuEntry } from '@/components';
import { problemSummary, tipsInTimeOrder } from '@/modules/building';
import { StatusGlyph } from '@/modules/track';
import type { THitResult } from '@/modules/simulation';
import { commandItem, getCommand, type TCommandId } from '../commands';
import { problemMenu } from '../menus';
import { askedFilmLength, formatTime, parseTime } from '@/modules/project';
import type { StudioCx } from '../StudioCx';
import { summaryWords } from './hit-summary';
import { sliderToZoom, zoomToSlider } from './timeline-layout';

/**
 * Timeline header like Logic's control bar: the hit summary at the left, Go to Beginning, Previous Hit, Play and
 * Next Hit as plain glyphs beside an LCD time readout in the middle, and Final Cut's zoom slider with Zoom to Fit
 * at the right
 */
export const Transport: React.FC<TTransportProps> = (props) => {
	const { cx, results, zoom, onZoom } = props;
	const playing = useFeatureState(cx.$playing);
	const project = useFeatureState(cx.$history)?.present ?? null;

	return (
		<div className="mm-transport" role="toolbar" aria-label="Transport">
			<div className="flex min-w-0 flex-1 items-center">{project != null ? <HitSummary cx={cx} results={results} /> : null}</div>
			<div className="flex items-center gap-2">
				<div className="flex items-center gap-px" role="group" aria-label="Playback" data-quick-help="transport">
					<TransportButton cx={cx} command="play.start" icon={<SkipBack size={16} strokeWidth={1.75} />} />
					<TransportButton cx={cx} command="play.previousHit" icon={<ChevronFirst size={17} strokeWidth={1.75} />} />
					<TransportButton
						cx={cx}
						command="play.toggle"
						title={playing ? 'Pause' : 'Play'}
						isActive={playing}
						icon={playing ? <Pause size={16} strokeWidth={1.75} fill="currentColor" /> : <Play size={16} strokeWidth={1.75} fill="currentColor" className="translate-x-px" />}
					/>
					<TransportButton cx={cx} command="play.nextHit" icon={<ChevronLast size={17} strokeWidth={1.75} />} />
					<RepeatButton cx={cx} />
				</div>
				<TimeReadout cx={cx} />
			</div>
			<div className="mm-transport-end flex flex-1 items-center justify-end">
				<ZoomControl cx={cx} zoom={zoom} onZoom={onZoom} />
			</div>
		</div>
	);
};

interface TTransportProps {
	cx: StudioCx;
	// Hit results of the latest run; null before the first one
	results: THitResult[] | null;
	zoom: number;
	onZoom: (zoom: number) => void;
}

/**
 * The hit summary, like Xcode's issue count of errors and warnings, read from the same problem model as the export
 * sheet, Layers and the Camera track, with the status mark they show: red for Problems, the amber triangle for tips. It
 * counts what's built, not the notes still to build: "11 built · all on time · 1 tip", "9 of 11 on time · 3 problems".
 * With problems a click goes to the first in time order and opens the bar's popover there, and the chevron or a
 * right-click lists them all, then the tips; with tips alone the chevron lists those. Until the run for the current edit arrives it reads "Checking…", and while Fix runs only
 * its progress line shows, in the notice.
 */
const HitSummary: React.FC<{ cx: StudioCx; results: THitResult[] | null }> = (props) => {
	const { cx, results } = props;
	// Build Track and Fix say how far they are in the notice, the one place for progress; the count waits until they end
	const fixing = useFeatureState(cx.assist.$fixing);
	const building = useFeatureState(cx.assist.$building);
	const problems = useFeatureState(cx.simulation.$problems);
	// Every workspace's problems and tips, as the export sheet counts them, so Track, Film and the sheet say one count,
	// like Xcode's issue navigator whichever file is open; choosing one goes to its workspace
	const checked = React.useMemo(() => problemSummary(problems), [problems]);
	const tips = React.useMemo(() => tipsInTimeOrder(problems), [problems]);
	const tipTitles = [...new Set(tips.map((issue) => issue.title))];
	// Its dot pulses with the bar's mark when an accept lands a new problem, so the two read as one
	const pulsedAt = useFeatureState(cx.bar.$pulsedAt);
	const isPulsing = pulsedAt > 0;
	const summary = { ...checked, label: summaryWords(checked, results?.filter((hit) => hit.pieceId != null).length ?? 0, tips.length) };
	const title = [summary.label, ...tipTitles].join('\n');
	const menu = (): TMenuEntry[] => problemMenu(cx, tips);
	if (!summary.total && !summary.problems.length && summary.state === 'checked') return null;

	if (fixing != null || building != null || summary.state === 'pending') {
		return (
			<span className="mm-hit-summary" data-tone="pending" role="status" aria-live="polite" data-quick-help="hitSummary">
				<LoaderCircle size={12} strokeWidth={2} className="animate-spin" aria-hidden />
				Checking…
			</span>
		);
	}
	if (!summary.problems.length) {
		// Beside the tips' amber triangle the words stay neutral, as Xcode's warning count colors only its glyph
		const status = (
			<span className="mm-hit-summary" data-tone={tips.length > 0 ? 'neutral' : summary.tone} role="status" title={title} data-quick-help={tips.length > 0 ? undefined : 'hitSummary'} onContextMenu={(event) => openContextMenu(event, menu())}>
				{tips.length > 0 ? (
					<span className="mm-hit-summary-dot" aria-hidden>
						<StatusGlyph tone="warn" isTip size={12} />
					</span>
				) : null}
				<span className="min-w-0 truncate">{summary.label}</span>
			</span>
		);
		// Tips alone list behind the same chevron as problems, so "6 tips" always leads to them
		return tips.length > 0 ? (
			<span className="mm-hit-summary-group" data-quick-help="hitSummary">
				{status}
				<MenuButton className="mm-hit-summary mm-hit-summary-chevron" title="Show every tip" items={menu()} label={<ChevronDown size={12} strokeWidth={2} />} />
			</span>
		) : (
			status
		);
	}
	return (
		<span className="mm-hit-summary-group" data-quick-help="hitSummary" onContextMenu={(event) => openContextMenu(event, menu())}>
			<button className="mm-hit-summary" data-tone="warn" onClick={() => cx.showFirstProblem()} title={['Show the first problem', ...tipTitles].join('\n')} type="button">
				{/* Every Problem is red, a note's or any other, so the mark is the bar's red one */}
				<span key={isPulsing ? pulsedAt : 'still'} className="mm-hit-summary-dot" data-pulse={isPulsing} aria-hidden>
					<StatusGlyph tone="bad" size={12} />
				</span>
				<span className="min-w-0 truncate">{summary.label}</span>
			</button>
			<MenuButton className="mm-hit-summary mm-hit-summary-chevron" title="Show every problem" items={menu()} label={<ChevronDown size={12} strokeWidth={2} />} />
		</span>
	);
};

/** A glyph button that runs a playback command and names it with its shortcut in the tooltip */
const TransportButton: React.FC<{ cx: StudioCx; command: TCommandId; icon: React.ReactNode; title?: string; isActive?: boolean }> = (props) => {
	const { cx, command, icon, title, isActive = false } = props;
	const target = getCommand(command);
	const label = title ?? target.title;
	return (
		<button
			className="mm-transport-button"
			onClick={() => target.run(cx)}
			title={target.shortcut == null ? label : `${label} (${target.shortcut})`}
			aria-label={label}
			aria-pressed={command === 'play.toggle' ? isActive : undefined}
			type="button"
		>
			{icon}
		</button>
	);
};

/** Repeat Range: playback loops the range on the ruler, like Logic's cycle button. A preview only. */
const RepeatButton: React.FC<{ cx: StudioCx }> = (props) => {
	const { cx } = props;
	useFeatureState(cx.$repeatRange);
	useFeatureState(cx.$history);
	const target = getCommand('play.repeat');
	const isOn = target.isChecked?.(cx) === true;
	return (
		<button className="mm-transport-button" data-repeat={isOn} onClick={() => target.run(cx)} title={`Repeat: play a range on the ruler again and again (${target.shortcut ?? ''})`} aria-label={target.title} aria-pressed={isOn} type="button">
			<Repeat size={15} strokeWidth={1.75} />
		</button>
	);
};

/**
 * Playhead position like Logic's LCD: the current time in tabular figures, the length beside it. A click
 * turns it into a field; Return goes to the typed time and Escape cancels.
 */
const TimeReadout: React.FC<{ cx: StudioCx }> = (props) => {
	const { cx } = props;
	const playhead = useFeatureState(cx.$playhead);
	const end = useFeatureState(cx.$history)?.present.length ?? 0;
	const [draft, setDraft] = React.useState<{ field: 'playhead' | 'length'; text: string } | null>(null);
	const [isInvalid, setIsInvalid] = React.useState(false);

	function startEditing(field: 'playhead' | 'length'): void {
		if (field === 'playhead') cx.$playing.set(false);
		setIsInvalid(false);
		setDraft({ field, text: formatTime(field === 'playhead' ? cx.$playhead.get() : end) });
	}

	function commit(): void {
		if (draft == null) return;
		const time = parseTime(draft.text);
		if (time == null) {
			setIsInvalid(true);
			return;
		}
		if (draft.field === 'playhead') cx.seek(Math.min(end, time));
		else {
			const length = askedFilmLength(time, end);
			if (Math.abs(length - end) > 1e-6) cx.execute([{ type: 'updateProject', patch: { length } }]);
		}
		setDraft(null);
	}

	const input = (field: 'playhead' | 'length', className: string, label: string): React.ReactElement => (
		<input
			className={className}
			value={draft?.text ?? ''}
			aria-label={label}
			aria-invalid={isInvalid}
			title={isInvalid ? 'Type a time like 1:23.45, 1:23 or seconds' : undefined}
			spellCheck={false}
			autoFocus
			data-field={field}
			onFocus={(event) => event.currentTarget.select()}
			onChange={(event) => {
				setIsInvalid(false);
				setDraft({ field, text: event.target.value });
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Enter') {
					event.preventDefault();
					commit();
				} else if (event.key === 'Escape') {
					event.preventDefault();
					setDraft(null);
				}
			}}
			onBlur={() => setDraft(null)}
		/>
	);

	return (
		<div className="mm-lcd" data-editing={draft != null} data-invalid={isInvalid}>
			{draft?.field === 'playhead' ? (
				input('playhead', 'mm-lcd-input', 'Go to time')
			) : (
				<button className="mm-lcd-time" onClick={() => startEditing('playhead')} title="Playhead position. Click to type a time." aria-label={`Playhead at ${formatTime(playhead)}. Click to type a time.`} type="button">
					{formatTime(playhead)}
				</button>
			)}
			{draft?.field === 'length' ? (
				input('length', 'mm-lcd-length mm-lcd-length-input', 'Film length')
			) : (
				<button className="mm-lcd-length" onClick={() => startEditing('length')} title="Film length. Click to type it, or drag the end marker on the ruler." aria-label={`Film length ${formatTime(end)}. Click to type it.`} type="button">
					{formatTime(end)}
				</button>
			)}
		</div>
	);
};

/** Final Cut's timeline zoom: a slider between − and + glyphs, then Zoom to Fit */
const ZoomControl: React.FC<{ cx: StudioCx; zoom: number; onZoom: (zoom: number) => void }> = (props) => {
	const { cx, zoom, onZoom } = props;
	const position = zoomToSlider(zoom);
	return (
		<div className="flex items-center gap-1" role="group" aria-label="Timeline zoom">
			<span className="mm-zoom-range flex items-center gap-1">
			<button className="mm-icon-button" data-size="medium" onClick={() => onZoom(zoom / 1.5)} title="Zoom Out (⌘ Scroll)" aria-label="Zoom Out" type="button">
				<Minus size={13} strokeWidth={1.75} />
			</button>
			<input
				className="mm-slider mm-zoom-slider"
				type="range"
				min={0}
				max={1000}
				value={Math.round(position * 1000)}
				style={{ ['--fill' as string]: `${position * 100}%` }}
				onChange={(event) => onZoom(sliderToZoom(Number(event.target.value) / 1000))}
				aria-label="Zoom"
				title="Zoom (pinch or ⌘ Scroll)"
			/>
			<button className="mm-icon-button" data-size="medium" onClick={() => onZoom(zoom * 1.5)} title="Zoom In (⌘ Scroll)" aria-label="Zoom In" type="button">
				<Plus size={13} strokeWidth={1.75} />
			</button>
			<span className="mx-1 h-4 w-px bg-[var(--separator)]" />
			</span>
			<button
				className="mm-icon-button" data-size="medium"
				onClick={(event) => openContextMenu(event, [{ ...commandItem(cx, 'view.timelineFit'), label: 'Zoom to Fit' }, commandItem(cx, 'film.fitToSong'), commandItem(cx, 'marker.add'), commandItem(cx, 'view.audioScrubbing'), commandItem(cx, 'view.partNotes')])}
				title="Timeline Options"
				aria-label="Timeline Options"
				aria-haspopup="menu"
				type="button"
			>
				<Ellipsis size={15} strokeWidth={1.75} />
			</button>
		</div>
	);
};
