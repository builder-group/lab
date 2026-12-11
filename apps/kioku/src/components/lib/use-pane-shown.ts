import React from 'react';

/**
 * Whether the pane around shows. The window keeps a few tabs it showed lately mounted and hidden, so switching back to
 * one is instant; what such a tab holds keeps its state but takes no keys and does no work for the screen while it
 * is hidden, such as listening on the window or reading again what changed, until it shows again. Everything outside
 * a kept tab shows.
 *
 * It is a state each pane keeps for as long as it lives, rather than a value, so showing or hiding a pane renders
 * nothing of its page: what follows it listens, see `useWhileShown`.
 */
export const PaneShownContext = React.createContext<TPaneShown>({
	get: () => true,
	listen: () => () => {}
});

/** Whether a pane shows, as a state its owner keeps, such as a `feature-state` state */
export interface TPaneShown {
	get: () => boolean;
	listen: (listener: (event: { value: boolean }) => void) => () => void;
}

/** The pane's state of whether it shows, the same for as long as the pane lives */
export function usePaneShown(): TPaneShown {
	return React.use(PaneShownContext);
}

/** Whether the pane around shows now, for a part that renders differently as it shows or hides */
export function useIsPaneShown(): boolean {
	const shown = usePaneShown();
	return React.useSyncExternalStore(
		React.useCallback((onChange: () => void) => shown.listen(onChange), [shown]),
		() => shown.get()
	);
}

/**
 * Runs `effect` while the pane around shows, and cleans it up while it is hidden, like an effect that ran only on
 * screen, such as a listener for the window's keys, without rendering anything as the pane shows or hides
 */
export function useWhileShown(
	effect: () => (() => void) | undefined,
	deps: React.DependencyList
): void {
	const shown = usePaneShown();
	React.useEffect(() => {
		let cleanup: (() => void) | null = null;
		const follow = (isShown: boolean): void => {
			if (isShown && cleanup == null) {
				cleanup = effect() ?? NOTHING;
			} else if (!isShown && cleanup != null) {
				cleanup();
				cleanup = null;
			}
		};
		follow(shown.get());
		const unlisten = shown.listen(({ value }) => follow(value));
		return () => {
			unlisten();
			cleanup?.();
		};
		// `deps` are the effect's, as for `useEffect`
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [shown, ...deps]);
}

function NOTHING(): void {}
