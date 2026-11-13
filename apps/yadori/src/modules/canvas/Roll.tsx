import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { useCanvasCx } from './CanvasProvider';
import { formatMetres, growsRoll, rollLeftText, rollOut, type TRoll } from './rolls';
import { connectionsOnPort } from './scene';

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

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

/** The roll becomes the cursor, just below the pointer so the port stays in view, with its chip while drawing */
export const RollCursor: React.FC = () => {
	const cx = useCanvasCx();
	const held = useFeatureState(cx.$heldMaterial);
	const pointer = useFeatureState(cx.$pointer);
	const connect = useFeatureState(cx.$connect);
	const camera = useFeatureState(cx.$camera);
	const refusal = useFeatureState(cx.$refusal);
	const rolls = useFeatureState(cx.$rolls);
	const roll = cx.heldRoll();

	if (connect != null) {
		const cursor = { x: connect.cursor.x * camera.zoom + camera.x, y: connect.cursor.y * camera.zoom + camera.y };
		const drawnMetres = connect.drawn / 1000;
		const out = connect.roll != null ? rollOut(connect.roll, drawnMetres) : null;
		const spin = REDUCED_MOTION.matches ? 0 : (connect.drawn / 200) * 360;
		// Drawn with nothing in hand, what comes along is the undecided spool, smaller, as nothing is being used up
		const spool = connect.roll ?? rolls.find((one) => one.materialId == null);
		// A port takes several, and a port already in use doesn't look any different to land on
		const alreadyOn = connect.target != null && cx.scene != null ? connectionsOnPort(cx.scene, connect.target) : 0;
		return (
			<div className="pointer-events-none absolute top-0 left-0" style={{ transform: `translate(${cursor.x + 16}px, ${cursor.y + 14}px)` }}>
				<div className="flex items-center gap-1.5">
					{spool != null ? <RollDisc left={out?.left ?? null} roll={spool} rollLength={out?.rollLength} size={connect.roll != null ? 34 : 22} spin={spin} /> : null}
					{refusal == null ? (
						<div className="bg-control shadow-float mono-tabular text-micro text-ink flex h-5 items-center gap-1.5 rounded-sm px-1.5 whitespace-pre" data-testid="length-chip">
							<span className="font-semibold">~{formatMetres(drawnMetres)}</span>
							{out?.left != null && connect.roll != null ? <span className="text-ink-2">{rollLeftText(connect.roll, out.left)} left</span> : null}
							{out != null && connect.roll != null && growsRoll(connect.roll, out) ? <span className="text-accent-strong" data-testid="roll-grows">now a {out.rollLength} m roll</span> : null}
							{out?.isTooLong === true ? <span className="text-warning">longer than any roll</span> : null}
							{alreadyOn > 0 ? <span className="text-ink-2" data-testid="port-joins">joins {alreadyOn === 1 ? 'the one' : `the ${String(alreadyOn)}`} on this port</span> : null}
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
