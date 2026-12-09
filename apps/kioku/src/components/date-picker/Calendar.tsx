import React from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '../display/icons';
import { cn } from '../lib/cn';
import { addDays, addMonths, weekdayIndex } from '../lib/dates';
import { useLibrary } from '../provider/LibraryProvider';

/**
 * Six weeks of days to pick from, Monday or Sunday first as the person set their week, like Notion's calendar. Days
 * are `YYYY-MM-DD`; `start` and `end` mark the chosen day or range. Each day is a circle, as Notion's and macOS's
 * calendars draw them: the accent for a chosen one, the hover fill under the pointer. Arrow keys move between days and
 * months, Page Up and Page Down by a month, and Enter picks. A range shows as one tinted band from its start's circle
 * to its end's, and while an end is being picked, the band reaches the hovered day, as in Notion.
 */
export const Calendar: React.FC<TCalendarProps> = (props) => {
	const { start, end, previewFrom = null, today, onPick, className } = props;
	const { labels, dates, weekStartsOn } = useLibrary();
	const isMonday = weekStartsOn === 'monday';
	// A day's column, 0 for the week's first day
	const column = (day: string): number =>
		isMonday ? weekdayIndex(day) : (weekdayIndex(day) + 1) % 7;
	const [hovered, setHovered] = React.useState<string | null>(null);
	// The day keyboard focus is on, which also decides the month shown
	const [focus, setFocus] = React.useState(() => start ?? today);
	const [month, setMonth] = React.useState(() => (start ?? today).slice(0, 7));
	const gridRef = React.useRef<HTMLDivElement>(null);
	const shouldFocusRef = React.useRef(false);
	// A day typed in the picker's field shows its month
	const [shownStart, setShownStart] = React.useState(start);
	if (start !== shownStart) {
		setShownStart(start);
		if (start != null) {
			setFocus(start);
			setMonth(start.slice(0, 7));
		}
	}

	const first = `${month}-01`;
	const cells = Array.from({ length: 42 }, (_v, i) => addDays(first, i - column(first)));
	const low = start != null && end != null && end < start ? end : start;
	const high = start != null && end != null && end < start ? start : end;
	// The range a pick on the hovered day would make
	const preview =
		previewFrom != null && hovered != null
			? hovered < previewFrom
				? { low: hovered, high: previewFrom }
				: { low: previewFrom, high: hovered }
			: null;
	const focusInMonth = focus.startsWith(month) ? focus : first;

	const showMonth = (step: number): void => {
		const next = addMonths(first, step);
		setMonth(next.slice(0, 7));
		setFocus(addMonths(focusInMonth, step));
	};
	const moveFocus = (day: string): void => {
		setFocus(day);
		setMonth(day.slice(0, 7));
		shouldFocusRef.current = true;
	};

	React.useEffect(() => {
		if (shouldFocusRef.current) {
			shouldFocusRef.current = false;
			gridRef.current
				?.querySelector<HTMLElement>(`[data-day="${focus}"]`)
				?.focus({ preventScroll: true });
		}
	}, [focus]);

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const step = KEY_STEPS[event.key];
		if (step == null) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (event.key === 'PageUp' || event.key === 'PageDown') {
			moveFocus(addMonths(focusInMonth, step));
		} else if (event.key === 'Home' || event.key === 'End') {
			moveFocus(
				addDays(focusInMonth, step === -1 ? -column(focusInMonth) : 6 - column(focusInMonth))
			);
		} else {
			moveFocus(addDays(focusInMonth, step));
		}
	};

	return (
		<div className={cn('select-none', className)}>
			<div className="flex h-(--h-calendar-header) items-center gap-0.5 pl-2">
				<span className="text-base-content flex-1 text-sm font-medium">{dates.month(first)}</span>
				{/* Plain buttons: the picker focuses the first one on open, which would show a tooltip */}
				<button
					type="button"
					onClick={() => moveFocus(today)}
					className={cn(NAV, 'w-auto px-1.5 text-xs font-medium')}
				>
					{labels.today}
				</button>
				<button
					type="button"
					aria-label={labels.previousMonth}
					onClick={() => showMonth(-1)}
					className={NAV}
				>
					<ChevronLeftIcon className="size-(--icon-sm)" />
				</button>
				<button
					type="button"
					aria-label={labels.nextMonth}
					onClick={() => showMonth(1)}
					className={NAV}
				>
					<ChevronRightIcon className="size-(--icon-sm)" />
				</button>
			</div>
			<div
				ref={gridRef}
				role="grid"
				aria-label={dates.month(first)}
				onKeyDown={onKeyDown}
				onPointerLeave={() => setHovered(null)}
				className="grid grid-cols-7 gap-y-0.5 px-1 pb-1 [--day-band:color-mix(in_oklab,var(--primary)_8%,transparent)] dark:[--day-band:color-mix(in_oklab,var(--primary)_20%,transparent)]"
			>
				{(isMonday ? labels.weekdays : [labels.weekdays[6], ...labels.weekdays.slice(0, 6)]).map(
					(day) => (
						<span
							key={day}
							role="columnheader"
							className="text-faint flex h-(--h-calendar-day) items-center justify-center text-xs"
						>
							{day}
						</span>
					)
				)}
				{cells.map((day) => {
					const isEdge = preview != null ? day === previewFrom : day === low || day === high;
					// One band from the range's start to its end, as in Notion
					const band =
						preview ?? (low != null && high != null && low !== high ? { low, high } : null);
					const isInBand = band != null && day >= band.low && day <= band.high;
					const isOutside = !day.startsWith(month);
					return (
						<button
							key={day}
							type="button"
							role="gridcell"
							data-day={day}
							aria-label={dates.day(day)}
							aria-selected={isEdge}
							data-in-band={isInBand ? '' : undefined}
							tabIndex={day === focusInMonth ? 0 : -1}
							onPointerEnter={() => setHovered(day)}
							onClick={() => {
								setFocus(day);
								onPick(day);
							}}
							className={cn(
								'group/day flex h-(--h-calendar-day) items-center justify-center text-sm tabular-nums outline-none',
								// The band runs from the start's middle to the end's, under their circles
								isInBand &&
									(day === band.low
										? 'bg-[linear-gradient(to_right,transparent_50%,var(--day-band)_50%)]'
										: day === band.high
											? 'bg-[linear-gradient(to_left,transparent_50%,var(--day-band)_50%)]'
											: 'bg-(--day-band)')
							)}
						>
							<span
								className={cn(
									'group-focus-visible/day:outline-ring flex size-(--h-calendar-day) items-center justify-center rounded-full transition-colors duration-100',
									isEdge
										? 'bg-primary text-primary-content'
										: isInBand
											? 'text-base-content group-hover/day:bg-fill-hover group-active/day:bg-fill-pressed'
											: cn(
													'group-hover/day:bg-fill-hover group-active/day:bg-fill-pressed',
													isOutside ? 'text-faint' : 'text-base-content'
												),
									day === today && !isEdge && 'text-primary-ink font-semibold'
								)}
							>
								{Number(day.slice(8))}
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
};

export interface TCalendarProps {
	start: string | null;
	end?: string | null;
	/** The start while the end is being picked, which the range to the hovered day is previewed from */
	previewFrom?: string | null;
	/** `YYYY-MM-DD`, shown first when nothing is chosen */
	today: string;
	onPick: (day: string) => void;
	className?: string;
}

const NAV =
	'text-faint hover:bg-fill-hover active:bg-fill-pressed hover:text-base-content flex h-(--control-h) min-w-(--control-h) items-center justify-center rounded transition-colors duration-100';

// Days for arrows, months for Page Up and Down, the week's ends for Home and End
const KEY_STEPS: Record<string, number> = {
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: -7,
	ArrowDown: 7,
	PageUp: -1,
	PageDown: 1,
	Home: -1,
	End: 1
};
