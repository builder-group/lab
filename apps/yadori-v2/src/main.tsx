import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initCore } from '@/environment/core';
import { host } from '@/environment/host';
import { installTestHook, ProjectCx, ProjectProvider } from '@/modules/project';
import { ShellCx, ShellProvider } from '@/modules/shell';
import { router } from './router';
import './styles.css';

// The core answers synchronously once its WebAssembly module has loaded
await initCore();

const projectCx = new ProjectCx(host);
const shellCx = new ShellCx();
if (import.meta.env.DEV) {
	installTestHook(projectCx);
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<StrictMode>
		<ProjectProvider cx={projectCx}>
			<ShellProvider cx={shellCx}>
				<RouterProvider router={router} />
			</ShellProvider>
		</ProjectProvider>
	</StrictMode>
);
