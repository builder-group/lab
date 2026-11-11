import { appConfig } from '@/environment';
import { registerServiceWorker } from '@/service-worker';
import { createRootRoute, HeadContent, Scripts } from '@tanstack/react-router';
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools';
import React from 'react';
import styles from '../styles.css?url';

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ name: 'viewport', content: 'width=device-width, initial-scale=1' },
			{ name: 'description', content: appConfig.description },
			{ title: appConfig.name }
		],
		links: [
			{ rel: 'stylesheet', href: styles },
			{ rel: 'icon', type: 'image/png', href: '/logo512.png' },
			{ rel: 'manifest', href: '/manifest.json' }
		]
	}),
	shellComponent: ShellComponent
});

/** Runs once in the browser, whichever page opens first. */
function BrowserStartup() {
	React.useEffect(() => {
		registerServiceWorker();
		// Not in the first download: only the documents read it.
		import('@/modules/pricebook').then(({ loadPriceBook }) => loadPriceBook()).catch(() => undefined);
	}, []);
	return null;
}

function ShellComponent(props: { children: React.ReactNode }) {
	const { children } = props;

	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			<body className="bg-background text-foreground font-sans antialiased">
				<BrowserStartup />
				{children}
				{import.meta.env.DEV ? <TanStackRouterDevtools position="bottom-left" /> : null}
				<Scripts />
			</body>
		</html>
	);
}
