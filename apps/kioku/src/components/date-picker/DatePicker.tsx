import React from 'react';
import { Switch } from '../input/Switch';
import { OVERLAY_SEPARATOR } from '../internal';
import { cn } from '../lib/cn';
import {
	isoDay,
	parseDateText,
	parseTimeText,
	timeOf,
	withTime,
	type TDateRange
} from '../lib/dates';
import { focusOnMount } from '../lib/popup-scroll';
import { Row } from '../overlay/Row';
import { useLibrary } from '../provider/LibraryProvider';
import { Calendar } from './Calendar';

/**
 * Notion's date picker, the one way Kioku picks a date: a field that reads typed dates, a calendar, End date for a
 * range, the owner's settings such as Date format, Include time, and Clear. It goes inside a popover; every change
 * reports at once through `onChange`. Picking a single day without a time is done, so it calls `onDone`, as do Enter in
 * the field and Clear.
 */
export const DatePicker: React.FC<TDatePickerProps> = (props) => {
	const { labels } = useLibrary();
	const {
		value,
		onChange,
		onDone,
		hasEnd = true,
		isRangeOnly = false,
		hasTime = true,
		today: todayProp,
		children,
		settings,
		className
	} = props;
	const [today] = React.useState(() => todayProp ?? isoDay(new Date()));
	const [date, setDate] = React.useState<TDateRange | null>(value);
	const [isRange, setIsRange] = React.useState(isRangeOnly || value?.end != null);
	const [isTimed, setIsTimed] = React.useState(() => value != null && timeOf(value.start) != null);
	// With End date on, which end the next pick on the calendar sets
	const [pickingEnd, setPickingEnd] = React.useState(false);

	const save = (next: TDateRange | null): void => {
		setDate(next);
		onChange(next);
	};
	const time = (end: 'start' | 'end'): string | null =>
		isTimed
			? (timeOf((end === 'end' ? date?.end : null) ?? date?.start ?? '') ?? DEFAULT_TIME)
			: null;

	const setEnd = (end: 'start' | 'end', day: string): void => {
		const picked = withTime(day, time(end));
		if (end === 'start' || date == null) {
			// A start after the end moves the end along
			const isAfterEnd = date?.end != null && date.end < picked;
			save({
				start: picked,
				end: isRange ? (isAfterEnd || date?.end == null ? picked : date.end) : null
			});
			return;
		}
		const [start, last] = picked < date.start ? [picked, date.start] : [date.start, picked];
		save({ start, end: last });
	};

	const pick = (day: string): void => {
		if (!isRange) {
			setEnd('start', day);
			if (!isTimed) {
				onDone?.();
			}
			return;
		}
		setEnd(pickingEnd && date != null ? 'end' : 'start', day);
		setPickingEnd(!pickingEnd || date == null);
	};

	const toggleRange = (checked: boolean): void => {
		setIsRange(checked);
		setPickingEnd(checked);
		if (date != null) {
			save({ start: date.start, end: checked ? date.start : null });
		}
	};
	const toggleTime = (checked: boolean): void => {
		setIsTimed(checked);
		if (date != null) {
			const set = (value: string): string =>
				withTime(value, checked ? (timeOf(value) ?? DEFAULT_TIME) : null);
			save({ start: set(date.start), end: date.end != null ? set(date.end) : null });
		}
	};

	return (
		<div
			className={cn('flex flex-col', className)}
			// Keys stay in the picker, so a table behind it doesn't move its selection; Escape still closes the popover,
			// and Tab where its owner takes it
			onKeyDown={(event) => {
				if (event.key !== 'Escape' && event.key !== 'Tab') {
					event.stopPropagation();
				}
			}}
		>
			<div className="flex flex-col gap-1 p-2 pb-1">
				<DateField
					label={isRange ? labels.startDate : labels.date}
					value={date?.start ?? null}
					today={today}
					isTimed={isTimed}
					autoFocus
					onFocus={() => setPickingEnd(false)}
					onDay={(day) => setEnd('start', day)}
					onTime={(next) => date != null && save({ ...date, start: withTime(date.start, next) })}
					onEnter={() => {
						if (!isRange) {
							onDone?.();
						}
					}}
				/>
				{isRange ? (
					<DateField
						label={labels.endDate}
						isEnd
						value={date?.end ?? null}
						today={today}
						isTimed={isTimed}
						onFocus={() => setPickingEnd(true)}
						onDay={(day) => setEnd('end', day)}
						onTime={(next) => date?.end != null && save({ ...date, end: withTime(date.end, next) })}
						onEnter={() => onDone?.()}
					/>
				) : null}
			</div>
			{children}
			<Calendar
				start={date?.start.slice(0, 10) ?? null}
				end={date?.end?.slice(0, 10) ?? null}
				previewFrom={isRange && pickingEnd ? (date?.start.slice(0, 10) ?? null) : null}
				today={today}
				onPick={pick}
				className="px-1"
			/>
			{hasEnd || hasTime ? <div className={cn(OVERLAY_SEPARATOR, 'mx-0')} /> : null}
			<div className="flex flex-col px-1">
				{hasEnd && !isRangeOnly ? (
					<SwitchRow label={labels.endDate} checked={isRange} onCheckedChange={toggleRange} />
				) : null}
				{settings}
				{hasTime ? (
					<SwitchRow label={labels.includeTime} checked={isTimed} onCheckedChange={toggleTime} />
				) : null}
			</div>
			<div className={cn(OVERLAY_SEPARATOR, 'mx-0')} />
			<div className="flex flex-col px-1 pb-1">
				<Row
					className="list-row-hover"
					render={
						<button
							type="button"
							disabled={date == null}
							onClick={() => {
								save(null);
								onDone?.();
							}}
						/>
					}
				>
					{labels.clear}
				</Row>
			</div>
		</div>
	);
};

export interface TDatePickerProps {
	/** The day or range, with times when `THH:MM` follows a day */
	value: TDateRange | null;
	/** Every change, `null` when cleared */
	onChange: (value: TDateRange | null) => void;
	/** Picking is done, so the popover can close */
	onDone?: () => void;
	/** Whether End date is offered, for a range */
	hasEnd?: boolean;
	/** Always a range, without the End date switch, such as a filter's "Is between" */
	isRangeOnly?: boolean;
	/** Whether Include time is offered */
	hasTime?: boolean;
	/** `YYYY-MM-DD`; this computer's day by default */
	today?: string;
	/** Shown between the field and the calendar, such as a filter's relative days */
	children?: React.ReactNode;
	/** Rows among End date and Include time, such as a property's Date format as a `PopoverSubmenu` */
	settings?: React.ReactNode;
	className?: string;
}

const DEFAULT_TIME = '09:00';

/**
 * The text field on top: the date in words, selected on open so typing replaces it. Enter, Escape, Tab or leaving the
 * field reads what was typed, so Escape closing the popover keeps it; text that isn't a date goes back to the date.
 */
const DateField: React.FC<{
	label: string;
	/** The range's end, which names its time and asks for its day by its own name */
	isEnd?: boolean;
	value: string | null;
	today: string;
	isTimed: boolean;
	autoFocus?: boolean;
	onFocus: () => void;
	onDay: (day: string) => void;
	onTime: (time: string) => void;
	onEnter: () => void;
}> = (props) => {
	const {
		label,
		isEnd = false,
		value,
		today,
		isTimed,
		autoFocus,
		onFocus,
		onDay,
		onTime,
		onEnter
	} = props;
	const { labels, dates } = useLibrary();
	const shown = value != null ? dates.day(value) : '';
	const shownTime = value != null ? (timeOf(value) ?? '') : '';
	const [draft, setDraft] = React.useState<string | null>(null);
	const [timeDraft, setTimeDraft] = React.useState<string | null>(null);

	const commitDay = (): boolean => {
		if (draft == null) {
			return true;
		}
		const day = parseDateText(draft, today);
		setDraft(null);
		if (day != null) {
			onDay(day);
		}
		return day != null;
	};
	const commitTime = (): void => {
		const time = timeDraft != null ? parseTimeText(timeDraft) : null;
		setTimeDraft(null);
		if (time != null) {
			onTime(time);
		}
	};

	return (
		<div className="flex gap-1">
			<input
				ref={autoFocus === true ? focusOnMount : undefined}
				aria-label={label}
				placeholder={isEnd ? labels.endDate : labels.typeDate}
				value={draft ?? shown}
				onChange={(event) => setDraft(event.target.value)}
				onFocus={(event) => {
					event.currentTarget.select();
					onFocus();
				}}
				onBlur={commitDay}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						if (commitDay()) {
							onEnter();
						}
					} else if (event.key === 'Escape' || event.key === 'Tab') {
						commitDay();
					}
				}}
				className={FIELD}
			/>
			{isTimed ? (
				<input
					aria-label={isEnd ? labels.endTime : labels.time}
					placeholder="09:00"
					disabled={value == null}
					value={timeDraft ?? shownTime}
					onChange={(event) => setTimeDraft(event.target.value)}
					onFocus={(event) => event.currentTarget.select()}
					onBlur={commitTime}
					onKeyDown={(event) => {
						if (event.key === 'Enter') {
							event.preventDefault();
							commitTime();
						} else if (event.key === 'Escape' || event.key === 'Tab') {
							commitTime();
						}
					}}
					className={cn(FIELD, 'w-16 flex-none tabular-nums')}
				/>
			) : null}
		</div>
	);
};

const FIELD =
	'bg-base-100 border-separator focus:outline-field text-base-content placeholder:text-faint selection:bg-primary/20 h-(--field-h) w-full min-w-0 flex-1 rounded border-[0.5px] px-2 text-sm outline-none disabled:opacity-55';

/** A row with a switch at its end, like Notion's End date and Include time */
const SwitchRow: React.FC<{
	label: string;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}> = (props) => {
	const { label, checked, onCheckedChange } = props;
	return (
		<Row className="list-row-hover" render={<label />}>
			<span className="flex-1">{label}</span>
			<Switch checked={checked} onCheckedChange={onCheckedChange} aria-label={label} />
		</Row>
	);
};
