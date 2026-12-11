import React from 'react';
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
	Select
} from '@/components';
import { firstWeekday } from '@/hooks';
import { cn } from '@/lib';
import type { TPeriod } from '../../workspace';
import { describeRepeat } from './repeat';
import { WEEKDAYS, type TRepeat, type TWeekday } from './template-settings';

/**
 * How a template repeats, like Notion's Repeat: every day, week on chosen weekdays, month on a day, quarter or
 * year, from a time of day. Kioku makes the page once it is due, while the app is open,
 * the next time it opens or when an agent works in the workspace.
 */
export const RepeatDialog: React.FC<TRepeatDialogProps> = (props) => {
	const { template, initial, onSave, onClose } = props;
	return (
		<Dialog open={template != null} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-md">
				{template != null && initial != null ? (
					<RepeatForm template={template} initial={initial} onSave={onSave} onClose={onClose} />
				) : null}
			</DialogContent>
		</Dialog>
	);
};

interface TRepeatDialogProps {
	/** The template whose repeat is set, `null` while closed */
	template: string | null;
	/** The repeat to start from: the template's own, or a new one with the period picked in the menu */
	initial: TRepeat | null;
	onSave: (repeat: TRepeat) => void;
	onClose: () => void;
}

const RepeatForm: React.FC<
	Omit<TRepeatDialogProps, 'template' | 'initial'> & {
		template: string;
		initial: TRepeat;
	}
> = (props) => {
	const { template, initial, onSave, onClose } = props;
	const [every, setEvery] = React.useState<TPeriod>(initial.every);
	// A repeat saved weekly without days is due on Monday; a new one starts on the first day of the person's week
	const [weekdays, setWeekdays] = React.useState<TWeekday[]>(
		() => initial.weekdays ?? [initial.every === 'week' ? 'monday' : firstWeekday()]
	);
	const weekOrder: readonly TWeekday[] =
		firstWeekday() === 'monday' ? WEEKDAYS : ['sunday', ...WEEKDAYS.slice(0, 6)];
	const [day, setDay] = React.useState(initial.day ?? 1);
	const [at, setAt] = React.useState(initial.at ?? '');

	const repeat: TRepeat = {
		template,
		every,
		...(every === 'week' ? { weekdays } : {}),
		...(every === 'month' ? { day } : {}),
		...(at !== '' ? { at } : {})
	};
	const toggleDay = (weekday: TWeekday): void => {
		const next = weekdays.includes(weekday)
			? weekdays.filter((d) => d !== weekday)
			: [...weekdays, weekday];
		// A weekly repeat keeps at least one day
		if (next.length > 0) {
			setWeekdays(weekOrder.filter((d) => next.includes(d)));
		}
	};

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				onSave(repeat);
			}}
		>
			<DialogHeader>
				<DialogTitle>Repeat “{template}”</DialogTitle>
				<DialogDescription>{describeRepeat(repeat)}</DialogDescription>
			</DialogHeader>
			<DialogBody className="gap-0 pt-3">
				<Field label="Repeat every">
					<Select
						label="Repeat every"
						value={every}
						onValueChange={setEvery}
						options={PERIODS}
						className="w-44"
					/>
				</Field>
				{every === 'week' ? (
					<Field label="On">
						<div role="group" aria-label="On" className="flex gap-1">
							{weekOrder.map((weekday) => {
								const isOn = weekdays.includes(weekday);
								return (
									<Button
										key={weekday}
										variant="bare"
										size="auto"
										aria-pressed={isOn}
										aria-label={weekday[0]?.toUpperCase() + weekday.slice(1)}
										onClick={() => toggleDay(weekday)}
										className={cn(
											// size: a weekday's round toggle, Reminders' 28
											'size-7 rounded-full text-xs font-medium',
											isOn
												? 'bg-primary text-primary-content hover:text-primary-content'
												: 'bg-fill-subtle text-muted hover:bg-fill-hover hover:text-muted'
										)}
									>
										{weekday[0]?.toUpperCase()}
									</Button>
								);
							})}
						</div>
					</Field>
				) : null}
				{every === 'month' ? (
					<Field label="On day">
						<Select
							label="On day"
							value={String(day)}
							onValueChange={(value) => setDay(Number(value))}
							options={MONTH_DAYS}
							className="w-44"
						/>
					</Field>
				) : null}
				<Field label="At" hint="Left empty, from the start of the day">
					<Input
						type="time"
						aria-label="At"
						value={at}
						onChange={(e) => setAt(e.target.value)}
						className="w-44"
					/>
				</Field>
				<p className="text-subtle pt-3 text-xs">
					Kioku makes the page while this workspace is open, or the next time it opens. Missed days
					aren't made up for.
				</p>
			</DialogBody>
			<DialogFooter>
				<Button type="button" variant="ghost" onClick={onClose}>
					Cancel
				</Button>
				<Button type="submit" variant="default" intent="primary">
					Save
				</Button>
			</DialogFooter>
		</form>
	);
};

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = (props) => {
	const { label, hint, children } = props;
	return (
		<div
			// size: a form row with a name and a hint, macOS 27's two-line form row
			className="border-separator flex min-h-12 items-center gap-4 border-b-[0.5px] py-2"
		>
			<div className="min-w-0 flex-1">
				<p className="text-base-content text-sm">{label}</p>
				{hint != null ? <p className="text-subtle truncate text-xs">{hint}</p> : null}
			</div>
			{children}
		</div>
	);
};

const PERIODS: { value: TPeriod; label: string }[] = [
	{ value: 'day', label: 'Day' },
	{ value: 'week', label: 'Week' },
	{ value: 'month', label: 'Month' },
	{ value: 'quarter', label: 'Quarter' },
	{ value: 'year', label: 'Year' }
];

const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => ({
	value: String(i + 1),
	label: String(i + 1)
}));
