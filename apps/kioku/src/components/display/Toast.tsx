import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import React from 'react';
import { buttonVariants } from '../input/Button';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import {
	CircleAlertIcon,
	CircleCheckIcon,
	LoaderCircleIcon,
	TriangleAlertIcon,
	XIcon
} from './icons';

/**
 * Shows toasts from anywhere, also outside React: `toasts.add({ title, type: 'success', actionProps: { children:
 * 'Undo', onClick } })`. `type` picks the icon: success, error, warning, loading or none for information. Its × shows
 * on its top-left corner while the pointer is over it or the keys reach it, as macOS's notifications have it, so the
 * text and the action keep the toast's whole width with even padding at both ends.
 * Several stack as macOS's notifications do: one shows, the others sit exactly behind it, counted by a `+N` on its
 * top-right corner, and spread into a list while the pointer is over the stack. No card peeks out above the front one,
 * as a web toast stack's does.
 * Timers pause while the pointer is over a toast and while the window is in the background.
 */
export const toasts = ToastPrimitive.createToastManager();

export type TToastType = 'success' | 'error' | 'warning' | 'loading';

/**
 * How long a toast shows. The e2e tests lengthen it with `window.kiokuToastTimeout` in a development build, so a toast
 * a test acts on is still there on a loaded machine, and they dismiss a toast rather than wait for it to go.
 */
const TIMEOUT = import.meta.env.DEV
	? ((globalThis as { kiokuToastTimeout?: number }).kiokuToastTimeout ?? 6000)
	: 6000;

/** Renders the toasts, stacked in the bottom right corner, 382px wide */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	return (
		<ToastPrimitive.Provider toastManager={toasts} limit={3} timeout={TIMEOUT}>
			{children}
			<ToastPrimitive.Portal>
				<ToastPrimitive.Viewport className="fixed right-4 bottom-4 z-(--z-toast) w-[min(382px,calc(100vw-2rem))] outline-none">
					<ToastList />
				</ToastPrimitive.Viewport>
			</ToastPrimitive.Portal>
		</ToastPrimitive.Provider>
	);
};

const ToastList: React.FC = () => {
	const { toasts: list } = ToastPrimitive.useToastManager();
	const { labels } = useLibrary();
	// Newest first: the front toast, and how many wait behind it
	const shown = list.filter(
		(toast) => toast.transitionStatus !== 'ending' && toast.limited !== true
	);
	const behind = shown.length - 1;
	return list.map((toast) => (
		<ToastPrimitive.Root
			key={toast.id}
			toast={toast}
			swipeDirection={['down', 'right']}
			className={cn(
				'group/toast bg-overlay text-base-content shadow-overlay absolute inset-x-0 bottom-0 mx-px rounded-(--radius-overlay) text-sm outline-none select-none',
				// Keeps the stack hovered while the pointer crosses the gap between toasts
				"after:absolute after:top-full after:left-0 after:h-2 after:w-full after:content-['']",
				// Rises from the window's foot by the moves' tier and goes faster; under Reduce Motion it only fades
				'[transition:transform_200ms_var(--ease-out-quint),opacity_150ms,height_200ms_var(--ease-out-quint)] data-ending-style:[transition-duration:150ms,100ms,150ms] motion-reduce:[transition:opacity_150ms]'
			)}
			style={(state) => ({
				zIndex: 'calc(1000 - var(--toast-index))',
				opacity: toastOpacity(state),
				height: state.expanded
					? 'var(--toast-height)'
					: 'var(--toast-frontmost-height, var(--toast-height))',
				transform: toastTransform(state),
				transformOrigin: 'bottom center'
			})}
		>
			<ToastPrimitive.Content className="flex h-full items-start gap-2 overflow-hidden p-4 transition-opacity duration-200 data-behind:opacity-0 data-expanded:opacity-100">
				{hasIcon(toast.type) ? (
					<span className="flex h-4 items-center [&_svg:not([class*='size-'])]:size-(--icon-base)">
						<ToastIcon type={toast.type} />
					</span>
				) : null}
				<div className="flex w-full min-w-0 items-start gap-2">
					<div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-3.5">
						<div className="flex min-w-0 flex-auto flex-col gap-0.5">
							<ToastPrimitive.Title className="text-base-content min-w-0 text-sm font-medium" />
							<ToastPrimitive.Description className="text-subtle text-sm font-normal break-words" />
						</div>
						{toast.actionProps != null ? (
							<ToastPrimitive.Action
								className={cn(
									buttonVariants({ variant: 'default', size: 'regular' }),
									'-my-1 shrink-0'
								)}
							/>
						) : null}
					</div>
				</div>
			</ToastPrimitive.Content>
			<ToastPrimitive.Close
				aria-label={labels.dismiss}
				className="bg-overlay text-muted shadow-overlay hover:text-base-content focus-visible:outline-ring absolute -top-2 -left-2 inline-flex size-5 items-center justify-center rounded-full opacity-0 transition-[color,opacity] duration-100 outline-none group-hover/toast:opacity-100 focus-visible:opacity-100"
			>
				<XIcon className="size-(--icon-xs)" />
			</ToastPrimitive.Close>
			{behind > 0 && toast.id === shown[0]?.id ? (
				// How many wait behind the front toast, on its corner as a count on a macOS badge; the stack spreads under
				// the pointer, where each shows itself
				<span
					aria-hidden
					className="bg-overlay text-muted shadow-overlay absolute -top-2 -right-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs tabular-nums transition-opacity duration-100 group-data-expanded/toast:opacity-0"
				>
					+{behind}
				</span>
			) : null}
		</ToastPrimitive.Root>
	));
};

const ToastIcon: React.FC<{ type: string | undefined }> = (props) => {
	const { type } = props;
	switch (type as TToastType | undefined) {
		case 'success':
			return <CircleCheckIcon className="text-success-ink" />;
		case 'error':
			return <CircleAlertIcon className="text-error-ink" />;
		case 'warning':
			return <TriangleAlertIcon className="text-warning-ink" />;
		case 'loading':
			return <LoaderCircleIcon className="text-subtle animate-spin" />;
		default:
			return null;
	}
};

// A neutral toast says what happened in its words alone, as Notion's, without an icon
function hasIcon(type: string | undefined): boolean {
	return type === 'success' || type === 'error' || type === 'warning' || type === 'loading';
}

/**
 * Collapsed, only the front toast shows, so none peeks out behind it; one coming, going or past the limit fades. The
 * opacity is the state's, since an inline style would override a class's.
 */
function toastOpacity(state: ToastPrimitive.Root.State): number | string {
	if (
		state.transitionStatus === 'starting' ||
		state.transitionStatus === 'ending' ||
		state.limited
	) {
		return 0;
	}
	return state.expanded ? 1 : 'calc(1 - min(var(--toast-index), 1))';
}

// Collapsed, toasts behind the front one sit exactly behind it; hovered, they spread into a list
function toastTransform(state: ToastPrimitive.Root.State): string {
	const swipeX = 'var(--toast-swipe-movement-x)';
	const swipeY = 'var(--toast-swipe-movement-y)';
	if (state.transitionStatus === 'starting') {
		return 'translateY(120%)';
	}
	if (state.transitionStatus === 'ending') {
		if (state.swipeDirection === 'right') {
			return `translateX(calc(${swipeX} + 120%))`;
		}
		return `translateY(calc(${swipeY} + 120%))`;
	}
	if (state.expanded) {
		return `translateX(${swipeX}) translateY(calc(var(--toast-offset-y) * -1 - var(--toast-index) * 0.5rem + ${swipeY}))`;
	}
	return `translateX(${swipeX}) translateY(${swipeY})`;
}
