import React from 'react';
import { ToastProvider } from '../display';
import { TooltipProvider } from '../overlay';
import { ThemeProvider } from './ThemeProvider';

/** Theme, tooltips, toasts and the window's focus state for everything below */
export const AppProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;

	// `data-window-inactive` drives the `inactive:` variant, which dims selection while the window is in the background
	React.useEffect(() => {
		const root = document.documentElement;
		const update = (): void => {
			root.toggleAttribute('data-window-inactive', !document.hasFocus());
		};
		update();
		window.addEventListener('focus', update);
		window.addEventListener('blur', update);
		return () => {
			window.removeEventListener('focus', update);
			window.removeEventListener('blur', update);
		};
	}, []);

	return (
		<ThemeProvider>
			<TooltipProvider>
				<ToastProvider>{children}</ToastProvider>
			</TooltipProvider>
		</ThemeProvider>
	);
};
