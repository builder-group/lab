import React from 'react';
import { DatePicker, Popover, PopoverContent } from '@/components';
import { useNow } from '@/hooks';
import { dateText, isoDay } from '@/lib';
import type { TPortalContext } from '../view/BlockPortals';
import { readDateMention, TEMPLATE_TODAY, writeDateMention } from './mention-value';

/**
 * A date mention's chip, "@Today" in muted text like Notion's. Clicking it opens the date picker; Clear removes
 * the mention. Today, Tomorrow and Yesterday follow the day as it changes.
 */
export const DateMention: React.FC<TDateMentionProps> = (props) => {
	const { value, readOnly, onChange, onClose } = props;
	const anchorRef = React.useRef<HTMLSpanElement>(null);
	const [isOpen, setIsOpen] = React.useState(false);
	const today = isoDay(new Date(useNow(60_000)));
	const isTemplate = value === TEMPLATE_TODAY;
	const date = isTemplate ? { start: today, end: null } : readDateMention(value);
	const label = isTemplate ? 'Today' : date != null ? dateText(date, 'relative', today) : value;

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
				title={isTemplate ? 'The day a page is made from this template' : undefined}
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
			<Popover open={isOpen} onOpenChange={(open) => !open && close()}>
				{/* The editor puts the caret back itself, after the mention, see `onClose` */}
				<PopoverContent anchor={anchorRef} finalFocus={false} className="w-(--w-menu) p-0">
					<DatePicker
						value={date}
						onChange={(next) => onChange(next != null ? writeDateMention(next) : null)}
						onDone={close}
					/>
				</PopoverContent>
			</Popover>
		</>
	);
};

interface TDateMentionProps extends TPortalContext {
	value: string;
	/** The mention's new value, or `null` to remove it */
	onChange: (value: string | null) => void;
	/** The picker closed, so the editor takes the caret back, right after the mention */
	onClose: () => void;
}
