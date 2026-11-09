import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { HelpTip } from '@/components';
import { partCountWords, splitBarFraction, splitFailureWords, splitPartMarbles, splitProgressWords } from '@/modules/music';
import { marbleColors } from '@/modules/project';
import type { TRecordingImport } from './recording-import';
import type { StudioCx } from './StudioCx';

/**
 * Review step for a recording, presented as a macOS sheet: Import brings in the song, and Split into Parts, like Logic's
 * Stem Splitter, first finds its vocals, drums, bass, guitar, piano and the rest, listed like a MIDI file's tracks so a
 * part gets a marble by checking it
 */
export const ImportRecordingSheet: React.FC<TImportRecordingSheetProps> = (props) => {
	const { cx } = props;
	const pending = useFeatureState(cx.sources.$recordingImport);

	React.useEffect(() => {
		if (pending == null) return;
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				cx.sources.cancelRecordingImport();
			}
			if (event.key === 'Enter') {
				event.preventDefault();
				event.stopPropagation();
				void cx.sources.confirmRecordingImport();
			}
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [cx, pending]);

	if (pending == null) return null;
	const { split } = pending;

	return (
		<div className="absolute inset-0 z-40 flex justify-center bg-black/10" onPointerDown={(event) => event.stopPropagation()}>
			<div role="dialog" aria-modal aria-label="Import Recording" className="mm-sheet w-[480px] !gap-4">
				<div className="flex items-center gap-1.5">
					<div className="flex-1 font-semibold">Import “{pending.file.name}”</div>
					<HelpTip text="The recording plays as the song. Split into Parts finds its vocals, drums, bass, guitar, piano and the rest, and the notes each one plays; check a part and it gets a marble that strikes them. The first split downloads the splitter, 60 MB, once for this Mac." />
				</div>

				{split.status === 'idle' ? (
					<div className="flex">
						<button className="mm-button" onClick={() => void cx.sources.splitRecording()} title="Find the vocals, drums, bass, guitar, piano and the rest, so a part can get a marble" type="button">
							Split into Parts
						</button>
					</div>
				) : null}

				{split.status === 'running' ? (
					<div className="flex flex-col gap-2" aria-live="polite">
						<div className="flex items-center gap-3">
							<span className="mm-tabular flex-1 text-[var(--text-secondary)]">{splitProgressWords(split.progress, split.left)}</span>
							<button className="mm-button" onClick={() => cx.sources.stopSplit()} title="Stop splitting" type="button">
								Stop
							</button>
						</div>
						<progress className="mm-progress" max={1} value={split.progress == null ? undefined : splitBarFraction(split.progress)} aria-label="Split into Parts progress" />
					</div>
				) : null}

				{split.status === 'failed' ? (
					<div className="flex items-center gap-3 rounded-[8px] border border-[var(--separator)] bg-[var(--content)] px-3 py-2">
						<span className="flex-1" title={split.details}>
							{splitFailureWords(split.kind, pending.file.name, split.details)}
						</span>
						<button className="mm-button" onClick={() => void cx.sources.splitRecording()} type="button">
							Try Again
						</button>
					</div>
				) : null}

				{split.status === 'done' ? <SplitParts cx={cx} pending={pending} /> : null}

				<div className="flex justify-end gap-2">
					<button className="mm-button" data-size="dialog" onClick={() => cx.sources.cancelRecordingImport()} title="Cancel (Esc)" type="button">
						Cancel
					</button>
					<button
						className="mm-button"
						data-size="dialog"
						data-variant="primary"
						disabled={split.status === 'running'}
						onClick={() => void cx.sources.confirmRecordingImport()}
						title="Import (↩)"
						type="button"
					>
						Import
					</button>
				</div>
			</div>
		</div>
	);
};

/** The parts, like a MIDI file's tracks: a checked part gets a marble; a silent one is greyed. Then where the notes go. */
const SplitParts: React.FC<{ cx: StudioCx; pending: TRecordingImport }> = (props) => {
	const { cx, pending } = props;
	if (pending.split.status !== 'done') return null;
	const { parts, duration } = pending.split.result;
	const { marbles, names } = splitPartMarbles(parts, pending.chosen, 0);
	const rows = marbles.map((notes, index) => ({ name: names[index] ?? '', color: marbleColors[index % marbleColors.length] ?? 'var(--accent)', notes }));
	const end = Math.max(1, duration);

	function toggle(id: string): void {
		cx.sources.chooseParts(pending.chosen.includes(id) ? pending.chosen.filter((item) => item !== id) : [...pending.chosen, id]);
	}

	return (
		<>
			<div className="flex flex-col rounded-[8px] border border-[var(--separator)] bg-[var(--content)]" aria-label="Parts">
				{parts.map((part) => {
					const isPlayable = !part.isSilent && part.notes.length > 0;
					return (
						<label key={part.id} className={`flex h-7 items-center gap-2 border-b border-[var(--separator)] px-3 last:border-b-0 ${isPlayable ? '' : 'text-[var(--text-tertiary)]'}`} data-silent={!isPlayable}>
							<input type="checkbox" className="mm-checkbox" checked={pending.chosen.includes(part.id)} disabled={!isPlayable} onChange={() => toggle(part.id)} />
							<span className="flex-1 truncate">{part.name}</span>
							<span className="mm-tabular text-[11px] text-[var(--text-secondary)]">{partCountWords(part)}</span>
						</label>
					);
				})}
			</div>
			{rows.length > 0 ? (
				<div className="flex flex-col gap-0.5 rounded-[8px] bg-[var(--canvas)] px-3 py-2" aria-label="Where the notes go">
					{rows.map((row) => (
						<div key={row.name} className="flex h-4 items-center gap-2">
							<span className="w-[64px] shrink-0 truncate text-[11px] text-[var(--text-secondary)]">{row.name}</span>
							<span className="relative h-full flex-1">
								{row.notes.map((note) => (
									<span
										key={note.time}
										className="absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
										style={{ left: `${(note.time / end) * 100}%`, background: row.color }}
									/>
								))}
							</span>
							<span className="mm-tabular w-[64px] shrink-0 text-right text-[11px] text-[var(--text-secondary)]">
								{row.notes.length} {row.notes.length === 1 ? 'note' : 'notes'}
							</span>
						</div>
					))}
				</div>
			) : null}
		</>
	);
};

interface TImportRecordingSheetProps {
	cx: StudioCx;
}
