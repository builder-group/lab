import { AlertDialog as AlertPrimitive } from '@base-ui/react/alert-dialog';
import React from 'react';
import { Button } from '../input/Button';
import { PopupPlace } from '../internal';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { RememberFocus, useFocusReturn } from './focus-return';
import { usePortalContainer } from './portal-container';

/**
 * A question that waits for an answer, macOS 26's alert: a narrow card in the window's middle with a bold title, a
 * short line under it and its buttons, every one centered. Two short buttons sit side by side, Cancel first, as the
 * Mac's do, and buttons that don't fit half the width stack full width with the default on top and Cancel last. The
 * first action is the default, the accent's filled button with the focus, which Return presses wherever focus is; a
 * destructive one is red, filled where it is the default. Escape and Cancel call `onCancel`, and a click outside does
 * nothing. An action doesn't close the alert: its owner does, by `open`.
 */
export const Alert: React.FC<TAlertProps> = (props) => {
	const { open, title, message, actions, cancelLabel, onCancel } = props;
	const { labels } = useLibrary();
	const focusReturn = useFocusReturn();
	const defaultRef = React.useRef<HTMLButtonElement>(null);
	const [primary] = actions;
	return (
		<AlertPrimitive.Root
			open={open}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					onCancel();
				}
			}}
		>
			<AlertPrimitive.Portal container={usePortalContainer()}>
				<AlertPrimitive.Backdrop className="overlay-motion fixed inset-0 z-(--z-dialog) bg-black/40" />
				<AlertPrimitive.Viewport className="pointer-events-none fixed inset-0 z-(--z-dialog) flex h-dvh items-center justify-center p-4">
					<AlertPrimitive.Popup
						data-slot="alert"
						initialFocus={defaultRef}
						finalFocus={focusReturn.finalFocus}
						onKeyDown={(event) => {
							// Return presses the default wherever focus is, as a Mac's alert; Space presses the focused button
							if (event.key === 'Enter' && !event.nativeEvent.isComposing && primary != null) {
								event.preventDefault();
								primary.onAction();
							}
						}}
						className="bg-overlay text-base-content shadow-overlay overlay-motion density-popup pointer-events-auto flex w-(--w-alert) max-w-full flex-col items-stretch rounded-(--radius-alert) p-(--alert-inset) pt-5 text-center outline-none"
					>
						<RememberFocus onOpen={focusReturn.remember} />
						<PopupPlace>
							<AlertPrimitive.Title className="text-sm font-bold text-balance">
								{title}
							</AlertPrimitive.Title>
							{message != null ? (
								<AlertPrimitive.Description className="text-base-content mt-1.5 text-xs text-pretty">
									{message}
								</AlertPrimitive.Description>
							) : null}
							<AlertButtons
								actions={actions}
								cancelLabel={cancelLabel ?? labels.cancel}
								defaultRef={defaultRef}
								onCancel={onCancel}
							/>
						</PopupPlace>
					</AlertPrimitive.Popup>
				</AlertPrimitive.Viewport>
			</AlertPrimitive.Portal>
		</AlertPrimitive.Root>
	);
};

export interface TAlertProps {
	open: boolean;
	/** The question, short and in sentence case, such as "Delete 3 pages?" */
	title: React.ReactNode;
	/** One or two short sentences on what follows, such as that Undo brings it back */
	message?: React.ReactNode;
	/** What the alert can do, the default first: one, or a few that stack */
	actions: readonly [TAlertAction, ...TAlertAction[]];
	/** Cancel's label, such as "Don't remove", the library's "Cancel" without one */
	cancelLabel?: string;
	/** Cancel, Escape, or closing the alert some other way */
	onCancel: () => void;
}

export interface TAlertAction {
	label: string;
	/** Deletes or takes something away, drawn red */
	isDestructive?: boolean;
	onAction: () => void;
}

/**
 * The buttons, side by side while two fit, else stacked. Whether a label fits is measured before the alert paints, so
 * the buttons never jump from one layout to the other.
 */
const AlertButtons: React.FC<TAlertButtonsProps> = (props) => {
	const { actions, cancelLabel, defaultRef, onCancel } = props;
	const rowRef = React.useRef<HTMLDivElement>(null);
	const canPair = actions.length === 1;
	const [isStacked, setIsStacked] = React.useState(!canPair);
	const labelsKey = [cancelLabel, ...actions.map((action) => action.label)].join('\n');

	React.useLayoutEffect(() => {
		const row = rowRef.current;
		if (!canPair || row == null) {
			setIsStacked(!canPair);
			return;
		}
		const half = (row.clientWidth - parseFloat(getComputedStyle(row).columnGap || '0')) / 2;
		setIsStacked(Array.from(row.children).some((button) => naturalWidth(button) > half));
	}, [canPair, labelsKey]);

	const width = isStacked ? 'w-full' : 'w-auto min-w-0 flex-1 basis-0';
	const buttons = actions.map((action, index) => {
		const isDefault = index === 0;
		const isDestructive = action.isDestructive === true;
		return (
			<Button
				key={action.label}
				ref={isDefault ? defaultRef : undefined}
				data-default={isDefault ? '' : undefined}
				intent={isDefault ? (isDestructive ? 'error' : 'primary') : 'neutral'}
				size="large"
				className={cn(
					'rounded-full',
					width,
					!isDefault && isDestructive && '[--intent-text-on-bg:var(--error-ink)]'
				)}
				onClick={action.onAction}
			>
				{action.label}
			</Button>
		);
	});
	const cancel = (
		<Button key="cancel" size="large" className={cn('rounded-full', width)} onClick={onCancel}>
			{cancelLabel}
		</Button>
	);
	return (
		<div ref={rowRef} className={cn('mt-4 flex gap-2', isStacked && 'flex-col')}>
			{isStacked ? [...buttons, cancel] : [cancel, ...buttons]}
		</div>
	);
};

interface TAlertButtonsProps {
	actions: readonly TAlertAction[];
	cancelLabel: string;
	defaultRef: React.RefObject<HTMLButtonElement | null>;
	onCancel: () => void;
}

// A button's width with its label on one line: the label's, which overflows rather than wraps, and its padding
function naturalWidth(button: Element): number {
	const range = document.createRange();
	range.selectNodeContents(button);
	const style = getComputedStyle(button);
	return (
		range.getBoundingClientRect().width +
		parseFloat(style.paddingLeft) +
		parseFloat(style.paddingRight)
	);
}
