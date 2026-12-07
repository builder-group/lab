import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import React from 'react';
import { buttonVariants } from '../input/Button';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import {
	CircleAlertIcon,
	CircleCheckIcon,
	InfoIcon,
	LoaderCircleIcon,
	TriangleAlertIcon,
	XIcon
} from './icons';

/**
 * Shows toasts from anywhere, also outside React: `toasts.add({ title, type: 'success', actionProps: { children:
 * 'Undo', onClick } })`. `type` picks the icon: success, error, warning, loading or none for information.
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
	return list.map((toast) => (
		<ToastPrimitive.Root
			key={toast.id}
			toast={toast}
			swipeDirection={['down', 'right']}
			className={cn(
				'bg-overlay text-base-content border-separator shadow-overlay absolute inset-x-0 bottom-0 mx-px rounded-(--radius-card) border-[0.5px] text-sm outline-none select-none',
				// Keeps the stack hovered while the pointer crosses the gap between toasts
				"after:absolute after:top-full after:left-0 after:h-2 after:w-full after:content-['']",
				'[transition:transform_400ms_var(--ease-out-quint),opacity_300ms,height_200ms_var(--ease-out-quint)]',
				'data-ending-style:opacity-0 data-limited:opacity-0 data-starting-style:opacity-0'
			)}
			style={(state) => ({
				zIndex: 'calc(1000 - var(--toast-index))',
				height: state.expanded
					? 'var(--toast-height)'
					: 'var(--toast-frontmost-height, var(--toast-height))',
				transform: toastTransform(state),
				transformOrigin: 'bottom center'
			})}
		>
			<ToastPrimitive.Content className="flex h-full items-start gap-2 overflow-hidden p-4 transition-opacity duration-200 data-behind:opacity-0 data-expanded:opacity-100">
				<span className="flex h-4 items-center [&_svg:not([class*='size-'])]:size-(--icon-base)">
					<ToastIcon type={toast.type} />
				</span>
				<div className="flex w-full min-w-0 items-start gap-2 pr-8">
					<div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-3.5">
						<div className="flex min-w-0 flex-auto flex-col gap-0.5">
							<ToastPrimitive.Title className="text-base-content min-w-0 text-sm font-medium" />
							<ToastPrimitive.Description className="text-subtle text-sm font-normal break-words" />
						</div>
						{toast.actionProps != null ? (
							<ToastPrimitive.Action
								className={cn(
									buttonVariants({ variant: 'solid', size: 'regular' }),
									'-my-1 shrink-0'
								)}
							/>
						) : null}
					</div>
				</div>
				<ToastPrimitive.Close
					aria-label={labels.dismiss}
					className="text-faint hover:bg-fill-hover hover:text-base-content focus-visible:outline-ring-inset absolute top-3.5 right-4 inline-flex size-5 flex-none items-center justify-center rounded transition-colors duration-100 outline-none"
				>
					<XIcon className="size-(--icon-sm)" />
				</ToastPrimitive.Close>
			</ToastPrimitive.Content>
		</ToastPrimitive.Root>
	));
};

const ToastIcon: React.FC<{ type: string | undefined }> = (props) => {
	const { type } = props;
	switch (type as TToastType | undefined) {
		case 'success':
			return <CircleCheckIcon className="text-success" />;
		case 'error':
			return <CircleAlertIcon className="text-error-ink" />;
		case 'warning':
			return <TriangleAlertIcon className="text-warning-ink" />;
		case 'loading':
			return <LoaderCircleIcon className="text-subtle animate-spin" />;
		default:
			return <InfoIcon className="text-subtle" />;
	}
};

// Collapsed, toasts behind the front one peek out slightly smaller; hovered, they spread into a list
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
	const scale = 'max(0, 1 - var(--toast-index) * 0.04)';
	return `translateX(${swipeX}) translateY(calc(${swipeY} - var(--toast-index) * 0.375rem)) scale(${scale})`;
}
