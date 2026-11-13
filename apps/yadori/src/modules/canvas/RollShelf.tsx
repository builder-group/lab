import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { formatQuantity } from '@/modules/inspector/format';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { materialWords, useProjectCx } from '@/modules/project';
import { IconPlus, useShellCx } from '@/modules/shell';
import { DRAWN_WITH } from './add-parts';
import { useCanvasCx } from './CanvasProvider';
import { RollDisc, rollLabel } from './Roll';
import { rollOut, type TRoll } from './rolls';

const FOLDED_KEY = 'yadori.rolls-folded';

function readFolded(): boolean {
	try {
		return localStorage.getItem(FOLDED_KEY) === '1';
	} catch {
		return false;
	}
}

/** What's drawn with, as things on a shelf: press one to hold it and every connection takes it, Esc to let go */
export const RollShelf: React.FC = () => {
	const cx = useCanvasCx();
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const words = materialWords(packs);
	const rolls = useFeatureState(cx.$rolls);
	const [isFolded, setIsFolded] = React.useState(readFolded);
	const materials = rolls.filter((roll) => roll.materialId != null);

	return (
		<section
			className="pb-1"
			data-testid="roll-shelf"
		>
			<button
				aria-expanded={!isFolded}
				className="text-label text-ink-2 hover:text-ink flex h-[22px] w-full items-center gap-1 px-3 font-semibold"
				data-testid="roll-shelf-toggle"
				onClick={() => {
					const next = !isFolded;
					setIsFolded(next);
					try {
						localStorage.setItem(FOLDED_KEY, next ? '1' : '0');
					} catch {
						// Storage is a convenience here. Without it, the section starts open next time.
					}
				}}
				type="button"
			>
				<svg aria-hidden className={cn('shrink-0 transition-transform [transition-duration:var(--duration-fast)]', isFolded && '-rotate-90')} fill="currentColor" height={8} viewBox="0 0 8 8" width={8}>
					<path d="M1 2.25h6L4 6Z" />
				</svg>
				<span className="min-w-0 flex-1 truncate text-left">{words.shelf}</span>
				{materials.length > 0 ? <span className="mono-tabular font-normal">{materials.length}</span> : null}
			</button>
			{!isFolded ? (
				<ul className="px-1.5">
					{materials.map((roll) => (
						<ShelfRoll key={roll.materialId} roll={roll} />
					))}
					<li>
						<button
							className="text-ui text-ink-2 hover:bg-hover hover:text-ink active:bg-press flex h-[26px] w-full items-center gap-2 rounded-sm px-1.5 text-left"
							data-testid="add-roll"
							onClick={() => {
								cx.add.openOn(DRAWN_WITH);
							}}
							type="button"
						>
							<span className="grid size-5 shrink-0 place-items-center">
								<IconPlus size={12} />
							</span>
							<span className="min-w-0 truncate">{words.add}</span>
						</button>
					</li>
				</ul>
			) : null}
		</section>
	);
};

const ShelfRoll: React.FC<{ roll: TRoll }> = (props) => {
	const { roll } = props;
	const cx = useCanvasCx();
	const shell = useShellCx();
	const { partsList } = usePanels();
	const heldMaterial = useFeatureState(cx.$heldMaterial);
	const connect = useFeatureState(cx.$connect);
	const landing = useFeatureState(cx.$landingRoll);
	const listed = useFeatureState(partsList.$rows).find((row) => row.id === roll.materialId);
	const document = useFeatureState(cx.project.$document);
	const isHeld = heldMaterial === roll.materialId;
	const out = rollOut(roll, isHeld && connect?.roll === roll ? connect.drawn / 1000 : 0);
	const isLanding = isHeld && landing === roll.materialId;
	const pressRef = React.useRef<{ x: number; y: number } | null>(null);
	const runIds = Object.entries(document.runs).flatMap(([id, run]) => (run.materialId === roll.materialId ? [id] : []));
	const toBuy = listed != null && listed.quantity > 0 && runIds.length > 0 ? formatQuantity(listed.quantity, listed.unit) : null;

	const hold = (): void => {
		if (isHeld) {
			cx.putRollDown();
			return;
		}
		// A roll only draws on a canvas, so holding one from the parts list goes to it
		if (shell.$view.value?.type !== 'canvas') {
			const canvasId = cx.project.$document.value.canvases[0]?.id;
			if (canvasId != null) {
				shell.showCanvas(canvasId);
			}
		}
		cx.pickUpRoll(roll.materialId);
	};
	// As every row in the sidebar: a press goes to what's drawn in it, and with nothing drawn it says what it is. The spool, a drag or R picks it up.
	const pressRow = (): void => {
		if (isHeld) {
			hold();
		} else if (runIds.length > 0) {
			cx.focusItems(runIds.map((id) => ({ kind: 'run' as const, id })));
		} else if (roll.materialId != null) {
			shell.openRight({ kind: 'peek', partId: roll.materialId });
		}
	};
	const [isOnSpool, setIsOnSpool] = React.useState(false);

	return (
		<li>
			<div
				aria-label={roll.name}
				aria-pressed={isHeld}
				className={cn('text-ui text-ink group/roll flex h-[28px] w-full items-center gap-2 rounded-sm px-1.5 text-left', isHeld ? 'bg-accent-tint' : 'hover:bg-hover active:bg-press', isLanding ? 'roll-landing' : null)}
				data-landing={isLanding}
				data-material={roll.materialId}
				data-testid="roll"
				onClick={(event) => {
					const press = pressRef.current;
					if (press == null || Math.hypot(event.clientX - press.x, event.clientY - press.y) < 4) {
						pressRow();
					}
				}}
				onKeyDown={(event) => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						pressRow();
					}
				}}
				onPointerDown={(event) => {
					pressRef.current = { x: event.clientX, y: event.clientY };
					if (roll.definition != null && roll.materialId != null) {
						shell.drag.begin(event, { type: 'list-part', partId: roll.materialId }, roll.definition);
					}
				}}
				role="button"
				tabIndex={0}
				title={runIds.length > 0 ? `${roll.name}: select its ${runIds.length === 1 ? 'connection' : `${String(runIds.length)} connections`}` : roll.name}
			>
				<button
					aria-label={`Pick up ${roll.name}`}
					className="hover:bg-control hover:shadow-control -my-1 -ml-1 shrink-0 rounded-full p-1 transition-shadow [transition-duration:var(--duration-instant)]"
					data-testid={isLanding ? 'roll-emptied' : 'roll-spool'}
					onClick={(event) => {
						event.stopPropagation();
						hold();
					}}
					onPointerEnter={() => {
						setIsOnSpool(true);
					}}
					onPointerLeave={() => {
						setIsOnSpool(false);
					}}
					title={isHeld ? 'Put it down (Esc)' : 'Pick it up and draw with it (R)'}
					type="button"
				>
					<RollDisc left={out.left} roll={roll} rollLength={out.rollLength} size={20} />
				</button>
				<span className="min-w-0 flex-1 truncate" data-testid="roll-name">{roll.shortName}</span>
				{isOnSpool ? (
					<span className="text-micro text-ink-2 shrink-0" data-testid="roll-spool-says">
						{isHeld ? 'Put down' : 'Pick up'}
					</span>
				) : toBuy != null && !isHeld ? (
					<span className="mono-tabular text-micro text-ink-2 shrink-0" data-testid="roll-buy" title={`To buy: ${toBuy}`}>
						{toBuy}
					</span>
				) : (
					<span className="mono-tabular text-micro text-ink-2 shrink-0" data-testid="roll-left">
						{rollLabel(roll, out.left)}
					</span>
				)}
			</div>
		</li>
	);
};
