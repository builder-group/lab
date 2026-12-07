import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { appConfig } from './environment';
import { App, KiokuLibrary } from './modules/shell';
import './styles.css';

// The browser tab's title in the web build; the desktop window takes its own from Rust
document.title = appConfig.name;

createRoot(document.getElementById('root') as HTMLElement).render(
	<StrictMode>
		<KiokuLibrary>
			<App />
		</KiokuLibrary>
	</StrictMode>
);
