import { ChevronLeft, ChevronRight } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';

/**
 * A month of days to pick from, weeks starting on Monday. Days are `YYYY-MM-DD`; `start` and `end` mark the
 * chosen day or range.
 */
export const Calendar: React.FC<TCalendarProps> = (props) => {
	const { start, end, today, onPick, className } = props;
	const [month, setMonth] = React.useState(() => (start ?? today).slice(0, 7));
	const [year, monthNumber] = month.split('-').map(Number) as [number, number];
	const first = new Date(year, monthNumber - 1, 1);
	// Monday is the first column
	const offset = (first.getDay() + 6) % 7;
	const daysInMonth = new Date(year, monthNumber, 0).getDate();
	const cells = Array.from({ length: Math.ceil((offset + daysInMonth) / 7) * 7 }, (_v, i) => {
		const day = i - offset + 1;
		return day >= 1 && day <= daysInMonth ? isoDay(year, monthNumber, day) : null;
	});
	const move = (step: number): void => {
		const next = new Date(year, monthNumber - 1 + step, 1);
		setMonth(isoDay(next.getFullYear(), next.getMonth() + 1, 1).slice(0, 7));
	};
	const low = start != null && end != null && end < start ? end : start;
	const high = start != null && end != null && end < start ? start : end;

	return (
		<div className={cn('select-none', className)}>
			<div className="flex h-8 items-center gap-1 pl-2">
				<span className="text-foreground flex-1 text-sm font-medium">
					{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
				</span>
				{/* Plain buttons: the picker focuses the first one on open, which would show a tooltip */}
				<button type="button" aria-label="Previous month" onClick={() => move(-1)} className={NAV}>
					<ChevronLeft className="size-3.5" />
				</button>
				<button type="button" aria-label="Next month" onClick={() => move(1)} className={NAV}>
					<ChevronRight className="size-3.5" />
				</button>
			</div>
			<div className="grid grid-cols-7 gap-y-0.5 px-1 pb-1">
				{WEEKDAYS.map((day) => (
					<span
						key={day}
						className="text-muted-foreground-3 flex h-7 items-center justify-center text-xs"
					>
						{day}
					</span>
				))}
				{cells.map((day, i) => {
					if (day == null) {
						// eslint-disable-next-line @eslint-react/no-array-index-key -- empty cells have no identity
						return <span key={`empty-${i}`} />;
					}
					const isEdge = day === low || day === high;
					const isInside = low != null && high != null && day > low && day < high;
					return (
						<button
							key={day}
							type="button"
							aria-label={day}
							aria-pressed={isEdge}
							onClick={() => onPick(day)}
							className={cn(
								'flex h-7 items-center justify-center rounded-md text-sm tabular-nums transition-colors duration-100',
								isEdge
									? 'bg-primary text-primary-foreground'
									: isInside
										? 'bg-primary-soft text-foreground'
										: 'text-foreground hover:bg-secondary',
								day === today && !isEdge && 'text-primary-ink font-semibold'
							)}
						>
							{Number(day.slice(8))}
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
	/** `YYYY-MM-DD`, shown first when nothing is chosen */
	today: string;
	onPick: (day: string) => void;
	className?: string;
}

const NAV =
	'text-icon-muted hover:bg-secondary hover:text-foreground flex size-6 items-center justify-center rounded-md transition-colors duration-100';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function isoDay(year: number, month: number, day: number): string {
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
