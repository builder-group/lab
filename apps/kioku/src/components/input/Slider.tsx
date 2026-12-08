import { Slider as SliderPrimitive } from '@base-ui/react/slider';
import React from 'react';
import { cn } from '../lib';

/**
 * A slider, macOS 27's at the regular size, measured: a 6px capsule track in an off switch's fill, the accent from its
 * start to the knob, a white 20 × 16 capsule knob on a soft shadow, and with `hasTicks` a 2px dot under the track for
 * every step. The knob stays inside the track's ends and grows with the interface size, by its own sizes, since the knob's place is measured from them. A setting that sizes something puts a small and a large "A"
 * beside it, `SliderEnds`.
 */
export const Slider: React.FC<TSliderProps> = (props) => {
	const {
		min = 0,
		max = 100,
		step = 1,
		hasTicks = false,
		'aria-label': ariaLabel,
		className,
		...rest
	} = props;
	const stepCount = Math.round((max - min) / step);
	return (
		<SliderPrimitive.Root
			data-slot="slider"
			min={min}
			max={max}
			step={step}
			thumbAlignment="edge"
			className={cn('w-full', className)}
			{...rest}
		>
			<SliderPrimitive.Control className="relative flex h-(--h-control-regular) w-full touch-none items-center select-none data-disabled:opacity-50">
				<SliderPrimitive.Track className="bg-fill-off relative h-1.5 w-full rounded-full">
					<SliderPrimitive.Indicator className="bg-primary rounded-full" />
					<SliderPrimitive.Thumb
						// WebKit's Tab reaches a form control only with a tab index of its own
						tabIndex={0}
						aria-label={ariaLabel}
						className="focus-visible:outline-ring h-[round(calc(16px*var(--ui-scale)),1px)] w-[round(calc(20px*var(--ui-scale)),1px)] rounded-full bg-white shadow-[0_0.5px_2px_oklch(0%_0_0/0.3),0_0_0_0.5px_oklch(0%_0_0/0.06)] outline-none"
					/>
				</SliderPrimitive.Track>
				{hasTicks && stepCount > 0 && stepCount <= 40 ? (
					<span
						aria-hidden
						// The dots sit under the track, at each step's place, the knob's half-width in from the ends
						className="pointer-events-none absolute inset-x-2.5 top-[calc(50%+5px)] h-0.5"
					>
						{Array.from({ length: stepCount + 1 }, (_, index) => (
							<span
								key={index}
								className="bg-separator-strong absolute top-0 size-0.5 -translate-x-1/2 rounded-full"
								style={{ left: `${String((index / stepCount) * 100)}%` }}
							/>
						))}
					</span>
				) : null}
			</SliderPrimitive.Control>
		</SliderPrimitive.Root>
	);
};

export type TSliderProps = Omit<SliderPrimitive.Root.Props<number>, 'thumbAlignment'> & {
	/** The slider's name, which its knob's input carries, as the one control people reach by keys */
	'aria-label'?: string;
	/** A dot under the track for every step, as macOS's ticked slider */
	'hasTicks'?: boolean;
};

/**
 * A slider that sizes something between a small and a large "A", as macOS's text size settings, with its value as a
 * percentage after it
 */
export const SliderEnds: React.FC<TSliderEndsProps> = (props) => {
	const { value, children, className } = props;
	return (
		<div className={cn('flex items-center gap-2', className)}>
			<span aria-hidden className="text-muted text-xs select-none">
				A
			</span>
			{children}
			<span aria-hidden className="text-muted text-base select-none">
				A
			</span>
			<span className="text-muted w-9 text-right text-sm tabular-nums select-none">
				{`${String(Math.round(value * 100))}%`}
			</span>
		</div>
	);
};

export interface TSliderEndsProps {
	/** The value, shown as a percentage, such as 1.1 as 110% */
	value: number;
	children: React.ReactNode;
	className?: string;
}
