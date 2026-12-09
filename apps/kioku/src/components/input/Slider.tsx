import { Slider as SliderPrimitive } from '@base-ui/react/slider';
import { cva } from 'class-variance-authority';
import React from 'react';
import type { TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A slider, macOS 27's at the regular size, measured: a 6px capsule track in an off switch's fill, the accent from its
 * start to the knob, a white 20 × 16 capsule knob on a soft shadow, and with `hasTicks` a 2px dot under the track for
 * every step, which the knob covers as it passes. The knob stays inside the track's ends and grows with the interface
 * size, by its own sizes, since the knob's place is measured from them. A setting that sizes something puts a small
 * and a large "A" beside it, `SliderEnds`. `scrubber` is a playback position, as QuickTime and Music draw it: a slim
 * 4px track whose played part is the secondary label's gray, not the accent, since a position is no setting, and a
 * small round knob that shows only while the pointer is over it, the keys are on it or it is dragged.
 */
export const Slider: React.FC<TSliderProps> = (props) => {
	const {
		min = 0,
		max = 100,
		step = 1,
		variant = 'default',
		hasTicks = false,
		isDisabled,
		'aria-label': ariaLabel,
		className,
		...rest
	} = props;
	const stepCount = Math.round((max - min) / step);
	return (
		<SliderPrimitive.Root
			data-slot="slider"
			disabled={isDisabled}
			min={min}
			max={max}
			step={step}
			thumbAlignment="edge"
			className={cn('w-full', className)}
			{...rest}
		>
			<SliderPrimitive.Control className="group/slider relative flex h-(--control-h) w-full touch-none items-center select-none data-disabled:opacity-50">
				{hasTicks && variant === 'default' && stepCount > 0 && stepCount <= 40 ? (
					<span
						aria-hidden
						// The dots sit under the track, at each step's place, the knob's half-width in from the ends, and
						// come before the track so the knob passes over them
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
				<SliderPrimitive.Track className={trackVariants({ variant })}>
					<SliderPrimitive.Indicator className={indicatorVariants({ variant })} />
					<SliderPrimitive.Thumb
						// WebKit's Tab reaches a form control only with a tab index of its own
						tabIndex={0}
						aria-label={ariaLabel}
						className={thumbVariants({ variant })}
					/>
				</SliderPrimitive.Track>
			</SliderPrimitive.Control>
		</SliderPrimitive.Root>
	);
};

export type TSliderProps = TWithIsDisabled<
	Omit<SliderPrimitive.Root.Props<number>, 'thumbAlignment'>
> & {
	/** `default` for a setting, `scrubber` for a playback position */
	'variant'?: (typeof SLIDER_VARIANTS)[number];
	/** The slider's name, which its knob's input carries, as the one control people reach by keys */
	'aria-label'?: string;
	/** A dot under the track for every step, as macOS's ticked slider */
	'hasTicks'?: boolean;
};

// The looks, which Settings › Components shows each of
export const SLIDER_VARIANTS = ['default', 'scrubber'] as const;

const trackVariants = cva('bg-fill-off relative w-full rounded-full', {
	variants: {
		variant: { default: 'h-1.5', scrubber: 'h-1' } satisfies Record<
			(typeof SLIDER_VARIANTS)[number],
			string
		>
	}
});

const indicatorVariants = cva('rounded-full', {
	variants: {
		variant: { default: 'bg-primary', scrubber: 'bg-muted' } satisfies Record<
			(typeof SLIDER_VARIANTS)[number],
			string
		>
	}
});

const thumbVariants = cva(
	'focus-visible:outline-ring rounded-full bg-white shadow-[0_0.5px_2px_oklch(0%_0_0/0.3),0_0_0_0.5px_oklch(0%_0_0/0.06)] outline-none',
	{
		variants: {
			variant: {
				default:
					'h-[round(calc(16px*var(--ui-scale)),1px)] w-[round(calc(20px*var(--ui-scale)),1px)]',
				scrubber:
					'size-[round(calc(12px*var(--ui-scale)),1px)] opacity-0 transition-opacity duration-100 group-hover/slider:opacity-100 focus-visible:opacity-100 data-dragging:opacity-100'
			} satisfies Record<(typeof SLIDER_VARIANTS)[number], string>
		}
	}
);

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
