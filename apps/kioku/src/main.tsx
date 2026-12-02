import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProvider } from './components';
import { appConfig } from './environment';
import { App } from './modules/shell';
import './styles.css';

// The browser tab's title in the web build; the desktop window takes its own from Rust
document.title = appConfig.name;

createRoot(document.getElementById('root') as HTMLElement).render(
	<StrictMode>
		<AppProvider>
			<App />
		</AppProvider>
	</StrictMode>
);
