import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { appConfig, logError } from './environment';
import { App, KiokuLibrary } from './modules/shell';
import './styles.css';

// The browser tab's title in the web build; the desktop window takes its own from Rust
document.title = appConfig.name;

// Errors outside render, such as a promise no code caught, go to Kioku's log
window.addEventListener('error', (event) => logError(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => logError(event.reason));

// A part's render error, which its error boundary shows in its place, and one no boundary took, go to Kioku's log
createRoot(document.getElementById('root') as HTMLElement, {
	onCaughtError: (error, info) => logError(error, info.componentStack),
	onUncaughtError: (error, info) => {
		console.error(error);
		logError(error, info.componentStack);
	}
}).render(
	<StrictMode>
		<KiokuLibrary>
			<App />
		</KiokuLibrary>
	</StrictMode>
);
