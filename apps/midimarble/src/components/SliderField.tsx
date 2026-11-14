import React from 'react';
import { ScrubField } from '@/components/ScrubField';

/** A slider with a typeable value field beside it, previewing while dragged and committing once on release */
export const SliderField: React.FC<TSliderFieldProps> = (props) => {
	const { id, label, value, min, max, step, unit, format, onPreview, onCommit } = props;
	const [draft, setDraft] = React.useState<number | null>(null);
	const shown = draft ?? value;
	function commit(): void {
		if (draft != null && draft !== value) onCommit(draft);
		setDraft(null);
	}
	return (
		<>
			<div className="mm-insp-slider">
				<input
					id={id}
					aria-label={label}
					className="mm-slider"
					type="range"
					min={min}
					max={max}
					step={step}
					value={shown}
					style={{ '--fill': `${((shown - min) / (max - min)) * 100}%` } as React.CSSProperties}
					onChange={(event) => {
						const next = Number(event.target.value);
						setDraft(next);
						onPreview?.(next);
					}}
					onPointerUp={commit}
					onKeyUp={commit}
					onBlur={commit}
				/>
			</div>
			{/* The value also takes typing and scrubs from its label, as every number does, and tightens in a narrow column */}
			<ScrubField
				id={`${id}-value`}
				label={label}
				name={label}
				value={shown}
				unit={unit}
				step={step}
				precision={decimalsOf(step)}
				min={min}
				max={max}
				format={format}
				parse={(text) => {
					const typed = Number.parseFloat(text.replace(',', '.').replace(/[^\d.+-]/g, ''));
					return Number.isFinite(typed) ? Math.round(typed / step) * step : null;
				}}
				onPreview={(next) => {
					setDraft(next);
					onPreview?.(next);
				}}
				onCancel={() => setDraft(null)}
				onCommit={(next) => {
					setDraft(null);
					if (next !== value) onCommit(Number(next.toFixed(6)));
				}}
			/>
		</>
	);
};

/** The decimal places a step keeps, such as 2 for 0.05 */
function decimalsOf(step: number): number {
	const text = String(step);
	return text.includes('.') ? text.length - text.indexOf('.') - 1 : 0;
}

interface TSliderFieldProps {
	id: string;
	label: string;
	value: number;
	min: number;
	max: number;
	step: number;
	unit: string;
	format: (value: number) => string;
	onPreview?: (value: number) => void;
	onCommit: (value: number) => void;
}
