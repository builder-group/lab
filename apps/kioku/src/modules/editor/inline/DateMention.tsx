import React from 'react';
import { DatePicker, Popover, PopoverContent } from '@/components';
import { useNow } from '@/hooks';
import { dateText, isoDay, type TDateRange } from '@/lib';
import { mentionWords } from '../model/schema';
import type { TPortalContext } from '../view/BlockPortals';

/**
 * A date mention's chip, "@Today" in muted text like Notion's, with the whole date on hover. Clicking it opens the date
 * picker; Clear removes the mention. Today, Tomorrow and Yesterday follow the day as it changes. A page's title shows
 * its mentions through it too.
 */
export const DateMention: React.FC<TDateMentionProps> = (props) => {
	const { start, end, readOnly, onChange, onClose } = props;
	const anchorRef = React.useRef<HTMLSpanElement>(null);
	const [isOpen, setIsOpen] = React.useState(false);
	const today = isoDay(new Date(useNow(60_000)));
	const isTemplate = start == null;
	const date = { start: start ?? today, end };
	const label = mentionWords({ start, end }, today);

	const close = (): void => {
		setIsOpen(false);
		onClose();
	};

	return (
		<>
			<span
				ref={anchorRef}
				role="button"
				aria-label={`Date ${label}`}
				// The whole date on hover, as Notion's mention shows it, "December 3, 2026" for "Today"
				title={
					isTemplate ? 'The day a page is made from this template' : dateText(date, 'full', today)
				}
				className="kioku-date-mention-chip"
				onMouseDown={(event) => {
					if (!readOnly) {
						event.preventDefault();
						setIsOpen(true);
					}
				}}
			>
				<span className="kioku-date-mention-at">@</span>
				{label}
			</span>
			<Popover open={isOpen} opener={anchorRef} onOpenChange={(open) => !open && close()}>
				{/* The editor puts the caret back itself, after the mention, see `onClose` */}
				<PopoverContent anchor={anchorRef} finalFocus={false} className="w-(--w-menu) p-0">
					<DatePicker value={date} onChange={onChange} onDone={close} />
				</PopoverContent>
			</Popover>
		</>
	);
};

/** A mention's day, or a range's first and last, as the engine read them; no `start` is a template's Today */
export interface TMentionDays {
	start: string | null;
	end: string | null;
}

interface TDateMentionProps extends TPortalContext, TMentionDays {
	/** The days picked, which the engine writes as the mention, or `null` to remove it */
	onChange: (days: TDateRange | null) => void;
	/** The picker closed, so the editor takes the caret back, right after the mention */
	onClose: () => void;
}
