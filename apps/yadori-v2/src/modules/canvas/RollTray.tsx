import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { IconPlus, useShellCx } from '@/modules/shell';
import { useCanvasCx } from './CanvasProvider';
import { formatMetres, rollLeftText, rollOut, type TRoll } from './rolls';

/**
 * A roll as a physical thing: a flanged spool with cable wound on it. The wound part thins as it empties, a mark on the hub
 * turns as it unspools, a hose shows its bore, and a multi-core cable shows its conductors.
 */
export const RollDisc: React.FC<TRollDiscProps> = (props) => {
	const { roll, left, rollLength = roll.rollLength, spin = 0, size = 34 } = props;
	const isUndecided = roll.materialId == null;
	const outer = 15.5;
	const hub = 5.5;
	const fraction = rollLength != null && left != null ? Math.max(0, Math.min(1, left / rollLength)) : 1;
	const woundOuter = hub + (outer - hub) * fraction;
	const middle = (hub + woundOuter) / 2;
	const width = woundOuter - hub;
	const isHollow = roll.look.pattern === 'hollow';
	const stripe = roll.look.stripes[1] ?? null;

	return (
		<svg aria-hidden height={size} viewBox="-17 -17 34 34" width={size}>
			<circle fill="var(--color-control)" r={16.25} stroke="var(--color-line-strong)" strokeWidth={0.75} />
			{isUndecided ? (
				<circle fill="none" r={11} stroke="var(--color-ink-3)" strokeDasharray="1.5 3" strokeLinecap="round" strokeWidth={3} transform={`rotate(${spin})`} />
			) : width > 0.05 ? (
				<g className="[transition:all_var(--duration-fast)_linear]">
					<circle fill="none" r={middle} stroke={roll.look.color} strokeWidth={width} />
					{stripe != null ? <circle fill="none" r={middle} stroke={stripe} strokeWidth={width / 2.4} /> : null}
					{isHollow ? <circle fill="none" r={middle} stroke="var(--color-canvas)" strokeWidth={Math.max(width * 0.32, 0.6)} /> : null}
				</g>
			) : null}
			<circle fill="var(--color-control)" r={hub} stroke="var(--color-line-strong)" strokeWidth={0.75} />
			<path d="M0 -3.4V-1.2" stroke="var(--color-ink-2)" strokeLinecap="round" strokeWidth={1.25} transform={`rotate(${spin})`} />
		</svg>
	);
};

interface TRollDiscProps {
	roll: TRoll;
	/** Metres left to show */
	left: number | null;
	/** The size of the roll that's on, when it isn't the one the roll is on now */
	rollLength?: number | null;
	/** Degrees turned */
	spin?: number;
	size?: number;
}

export function rollLabel(roll: TRoll, left: number | null): string {
	if (roll.materialId == null) {
		return '';
	}
	if (roll.lengths.length === 0 || left == null) {
		return roll.used > 0 ? `~${formatMetres(roll.used)}` : 'by metre';
	}
	return rollLeftText(roll, left);
}

const RollButton: React.FC<{ roll: TRoll; isVertical: boolean }> = (props) => {
	const { roll, isVertical } = props;
	const cx = useCanvasCx();
	const heldMaterial = useFeatureState(cx.$heldMaterial);
	const connect = useFeatureState(cx.$connect);
	const landing = useFeatureState(cx.$landingRoll);
	const isHeld = heldMaterial === roll.materialId;
	const drawnMetres = isHeld && connect?.roll === roll ? connect.drawn / 1000 : 0;
	const out = rollOut(roll, drawnMetres);
	const isLanding = isHeld && landing === roll.materialId && roll.materialId != null;

	return (
		<div className="flex shrink-0 items-end gap-1">
			{isLanding ? (
				<div className="flex flex-col items-center" data-testid="roll-emptied">
					<RollDisc left={0} roll={roll} />
				</div>
			) : null}
			<button
				aria-label={`Pick up ${roll.name}`}
				aria-pressed={isHeld}
				className={cn(
					'group flex flex-col items-center rounded-md px-1 pt-1 pb-0.5 transition-transform [transition-duration:var(--duration-fast)]',
					isHeld ? 'bg-accent-tint -translate-y-1' : 'hover:bg-hover hover:-translate-y-0.5',
					isLanding ? 'roll-landing' : null,
					isVertical ? 'w-full' : null
				)}
				data-material={roll.materialId ?? 'undecided'}
				data-testid="roll"
				onClick={() => {
					if (isHeld) {
						cx.putRollDown();
					} else {
						cx.pickUpRoll(roll.materialId);
					}
				}}
				title={roll.materialId == null ? 'Draw now, and choose what it’s made of later' : roll.name}
				type="button"
			>
				<div className={cn(isHeld && connect == null ? 'opacity-40' : null)}>
					<RollDisc left={out.left} roll={roll} rollLength={out.rollLength} size={isVertical ? 28 : 32} />
				</div>
				<span className={cn('text-micro text-ink mt-0.5 max-w-[66px] truncate font-medium', isVertical ? 'hidden' : null)} data-testid="roll-name">
					{roll.shortName}
				</span>
				<span className="mono-tabular text-micro text-ink-3 h-3 whitespace-nowrap" data-testid="roll-left">
					{rollLabel(roll, out.left)}
				</span>
			</button>
		</div>
	);
};

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Floats above the work: rolls you pick up and roll out */
export const RollTray: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const rolls = useFeatureState(cx.$rolls);
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const [more, setMore] = React.useState({ before: false, after: false });

	// Whether rolls lie past either edge, so the tray can say there's more
	const measure = React.useCallback(() => {
		const element = scrollRef.current;
		if (element != null) {
			const next = { before: element.scrollLeft > 1, after: element.scrollLeft + element.clientWidth < element.scrollWidth - 1 };
			setMore((known) => (known.before === next.before && known.after === next.after ? known : next));
		}
	}, []);
	React.useLayoutEffect(() => {
		measure();
		const element = scrollRef.current;
		if (element == null) {
			return;
		}
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		// The tray sits on the stage, where a wheel pans. Over rolls with more to show it moves the rolls.
		const onWheel = (event: WheelEvent): void => {
			if (element.scrollWidth > element.clientWidth) {
				element.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
				event.stopPropagation();
				event.preventDefault();
			}
		};
		element.addEventListener('wheel', onWheel, { passive: false });
		return () => {
			observer.disconnect();
			element.removeEventListener('wheel', onWheel);
		};
	}, [measure, rolls.length]);
	const nudge = (direction: 1 | -1): void => {
		scrollRef.current?.scrollBy({ left: direction * 160, behavior: REDUCED_MOTION.matches ? 'auto' : 'smooth' });
	};

	return (
		<div
			className="bg-control shadow-float pointer-events-auto relative flex max-w-full items-end gap-0.5 rounded-lg px-1 py-1"
			data-testid="roll-tray"
			role="toolbar"
			aria-label="Rolls"
		>
			<div className="relative flex min-w-0 items-end">
				<div
					className="flex min-w-0 items-end gap-0.5 overflow-x-auto [scrollbar-width:none]"
					data-testid="roll-tray-rolls"
					onScroll={measure}
					ref={scrollRef}
					style={{ maskImage: more.before || more.after ? `linear-gradient(to right, ${more.before ? 'transparent, black 28px' : 'black'}, ${more.after ? 'black calc(100% - 28px), transparent' : 'black'})` : undefined }}
				>
					{rolls.map((roll) => (
						<RollButton isVertical={false} key={roll.materialId ?? 'undecided'} roll={roll} />
					))}
				</div>
				{more.before ? <MoreRolls direction={-1} onPress={nudge} /> : null}
				{more.after ? <MoreRolls direction={1} onPress={nudge} /> : null}
			</div>
			<button
				aria-label="Add a roll from the Catalog"
				className="text-ink-3 hover:text-ink hover:bg-hover mb-6 ml-0.5 grid size-7 shrink-0 place-items-center rounded-md"
				onClick={() => {
					shell.showCatalogMaterials();
				}}
				title="Add a roll from the Catalog"
				type="button"
			>
				<IconPlus size={14} />
			</button>
		</div>
	);
};

/** There are more rolls this way */
const MoreRolls: React.FC<{ direction: 1 | -1; onPress: (direction: 1 | -1) => void }> = (props) => {
	const { direction, onPress } = props;

	return (
		<button
			aria-label={direction > 0 ? 'More rolls' : 'Earlier rolls'}
			className={cn('bg-control shadow-control text-ink-2 hover:text-ink canvas-pop absolute top-3 grid size-6 place-items-center rounded-full', direction > 0 ? 'right-0' : 'left-0')}
			data-testid="roll-tray-more"
			onClick={() => {
				onPress(direction);
			}}
			type="button"
		>
			<svg aria-hidden height={10} viewBox="0 0 10 10" width={10}>
				<path d={direction > 0 ? 'M3.5 1.5 7 5 3.5 8.5' : 'M6.5 1.5 3 5 6.5 8.5'} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
			</svg>
		</button>
	);
};

export const RailRolls: React.FC = () => {
	const cx = useCanvasCx();
	const rolls = useFeatureState(cx.$rolls);

	return (
		<div className="border-line mt-1 flex w-full flex-col items-center gap-0.5 border-t px-0.5 pt-1" data-testid="rail-rolls">
			{rolls.map((roll) => (
				<RollButton isVertical key={roll.materialId ?? 'undecided'} roll={roll} />
			))}
		</div>
	);
};

/** The roll becomes the cursor, just below the pointer so the port stays in view, with its chip while drawing */
export const RollCursor: React.FC = () => {
	const cx = useCanvasCx();
	const held = useFeatureState(cx.$heldMaterial);
	const pointer = useFeatureState(cx.$pointer);
	const connect = useFeatureState(cx.$connect);
	const camera = useFeatureState(cx.$camera);
	const refusal = useFeatureState(cx.$refusal);
	const rolls = useFeatureState(cx.$rolls);
	const hasAddPanel = useFeatureState(cx.shell.$appearance).adding === 'panel';
	const roll = cx.heldRoll();

	if (connect != null) {
		const cursor = { x: connect.cursor.x * camera.zoom + camera.x, y: connect.cursor.y * camera.zoom + camera.y };
		const drawnMetres = connect.drawn / 1000;
		const out = connect.roll != null ? rollOut(connect.roll, drawnMetres) : null;
		const spin = REDUCED_MOTION.matches ? 0 : (connect.drawn / 200) * 360;
		// Drawn with nothing in hand, what comes along is the undecided spool, smaller, as nothing is being used up
		const spool = connect.roll ?? (hasAddPanel ? rolls.find((one) => one.materialId == null) : null);
		return (
			<div className="pointer-events-none absolute top-0 left-0" style={{ transform: `translate(${cursor.x + 16}px, ${cursor.y + 14}px)` }}>
				<div className="flex items-center gap-1.5">
					{spool != null ? <RollDisc left={out?.left ?? null} roll={spool} rollLength={out?.rollLength} size={connect.roll != null ? 34 : 22} spin={spin} /> : null}
					{refusal == null ? (
						<div className="bg-control shadow-float mono-tabular text-micro text-ink flex h-5 items-center gap-1.5 rounded-sm px-1.5 whitespace-pre" data-testid="length-chip">
							<span className="font-semibold">~{formatMetres(drawnMetres)}</span>
							{out?.left != null && connect.roll != null ? <span className="text-ink-2">{rollLeftText(connect.roll, out.left)} left</span> : null}
							{out?.isTooLong === true ? <span className="text-warning">longer than any roll</span> : null}
						</div>
					) : null}
				</div>
			</div>
		);
	}
	if (held === undefined || roll == null || pointer == null) {
		return null;
	}

	return (
		<div className="pointer-events-none absolute top-0 left-0" data-testid="roll-cursor" style={{ transform: `translate(${pointer.x + 14}px, ${pointer.y + 14}px)` }}>
			<RollDisc left={roll.left} roll={roll} />
		</div>
	);
};
