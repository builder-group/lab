import React from 'react';
import { cn } from '../lib';

/**
 * How far a known amount of work is, as a ring: macOS's determinate circular progress indicator, beside `Spinner`,
 * which waits without knowing. The track in the selected fill's tone, the part done in the accent from the top,
 * clockwise. It takes the size of an icon in its place, 18px in a sidebar row by default; `label` names it for a screen
 * reader, which reads `value` of `max`.
 */
export const ProgressRing: React.FC<TProgressRingProps> = (props) => {
	const { value, max, label, className } = props;
	const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
	return (
		<svg
			role="progressbar"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={max}
			aria-valuenow={value}
			viewBox="0 0 18 18"
			className={cn('size-(--icon-sidebar) shrink-0 -rotate-90', className)}
		>
			<circle
				cx="9"
				cy="9"
				r={RADIUS}
				fill="none"
				strokeWidth="2"
				className="stroke-fill-selected"
			/>
			{share > 0 ? (
				<circle
					cx="9"
					cy="9"
					r={RADIUS}
					fill="none"
					strokeWidth="2"
					strokeLinecap="round"
					pathLength={1}
					strokeDasharray={`${share} 1`}
					className="stroke-primary duration-base transition-[stroke-dasharray]"
				/>
			) : null}
		</svg>
	);
};

export interface TProgressRingProps {
	value: number;
	max: number;
	label: string;
	className?: string;
}

const RADIUS = 7;
