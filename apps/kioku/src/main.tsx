import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { appConfig, loadDeviceSettings } from './environment';
import './styles.css';

// The browser tab's title in the web build; the desktop window takes its own from Rust
document.title = appConfig.name;

// The person's settings before any module reads one, as several do when they load, such as the sizes
await loadDeviceSettings();
const { App, KiokuLibrary } = await import('./modules/shell');

createRoot(document.getElementById('root') as HTMLElement).render(
	<StrictMode>
		<KiokuLibrary>
			<App />
		</KiokuLibrary>
	</StrictMode>
);
