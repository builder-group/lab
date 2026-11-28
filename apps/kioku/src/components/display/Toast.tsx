import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import { X } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';

/**
 * Shows toasts from anywhere, also outside React: `toasts.add({ title, actionProps: { children: 'Undo', onClick } })`.
 * Timers pause while the pointer is over a toast and while the window is in the background.
 */
export const toasts = ToastPrimitive.createToastManager();

/** Renders the toasts, stacked in the bottom right corner */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	return (
		<ToastPrimitive.Provider toastManager={toasts} limit={3} timeout={6000}>
			{children}
			<ToastPrimitive.Portal>
				<ToastPrimitive.Viewport className="fixed right-4 bottom-4 z-[600] w-[min(340px,calc(100vw-2rem))] outline-none">
					<ToastList />
				</ToastPrimitive.Viewport>
			</ToastPrimitive.Portal>
		</ToastPrimitive.Provider>
	);
};

const ToastList: React.FC = () => {
	const { toasts: list } = ToastPrimitive.useToastManager();
	return list.map((toast) => (
		<ToastPrimitive.Root
			key={toast.id}
			toast={toast}
			swipeDirection={['down', 'right']}
			className={cn(
				'bg-popover text-foreground border-border-2 shadow-overlay absolute inset-x-0 bottom-0 rounded-lg border-[0.5px] outline-none select-none',
				// Keeps the stack hovered while the pointer crosses the gap between toasts
				"after:absolute after:top-full after:left-0 after:h-2 after:w-full after:content-['']",
				'[transition:transform_400ms_var(--ease-out-quint),opacity_300ms,height_150ms]',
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
			<ToastPrimitive.Content className="flex h-full items-center gap-2 overflow-hidden py-2 pr-2 pl-3 transition-opacity duration-200 data-behind:opacity-0 data-expanded:opacity-100">
				<div className="min-w-0 flex-1">
					<ToastPrimitive.Title className="truncate text-sm font-medium" />
					<ToastPrimitive.Description className="text-muted-foreground-1 text-xs" />
				</div>
				<ToastPrimitive.Action className="text-primary-ink hover:bg-secondary h-6 shrink-0 rounded-md px-2 text-xs font-medium transition-colors" />
				<ToastPrimitive.Close
					aria-label="Dismiss"
					className="text-icon-muted hover:bg-secondary hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded-md transition-colors"
				>
					<X className="size-3.5" />
				</ToastPrimitive.Close>
			</ToastPrimitive.Content>
		</ToastPrimitive.Root>
	));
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
