import React from 'react';
import { ToastProvider } from '../display';
import { TooltipProvider } from '../overlay';
import { ThemeProvider } from './ThemeProvider';

/** Theme, tooltips and toasts, for everything below */
export const AppProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;

	return (
		<ThemeProvider>
			<TooltipProvider>
				<ToastProvider>{children}</ToastProvider>
			</TooltipProvider>
		</ThemeProvider>
	);
};
