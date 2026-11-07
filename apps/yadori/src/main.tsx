import './strict-page';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initCore } from '@/environment/core';
import { host } from '@/environment/host';
import { installMcpTestHook, McpCx, McpProvider } from '@/modules/mcp';
import { installTestHook, ProjectCx, ProjectProvider } from '@/modules/project';
import { ShellCx, ShellProvider } from '@/modules/shell';
import { router } from './router';
import './styles.css';


// The core answers synchronously once its WebAssembly module has loaded
await initCore();

const projectCx = new ProjectCx(host);
const mcpCx = new McpCx(projectCx, host);
const shellCx = new ShellCx();
if (import.meta.env.DEV) {
	installTestHook(projectCx);
	installMcpTestHook(mcpCx);
}

createRoot(document.getElementById('root') as HTMLElement).render(
	<StrictMode>
		<ProjectProvider cx={projectCx}>
			<ShellProvider cx={shellCx}>
				<McpProvider cx={mcpCx}>
					<RouterProvider router={router} />
				</McpProvider>
			</ShellProvider>
		</ProjectProvider>
	</StrictMode>
);
