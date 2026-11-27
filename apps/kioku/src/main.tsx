import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProvider } from './components';
import { App } from './modules/shell';
import './styles.css';

createRoot(document.getElementById('root') as HTMLElement).render(
	<StrictMode>
		<AppProvider>
			<App />
		</AppProvider>
	</StrictMode>
);
