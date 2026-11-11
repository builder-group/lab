import { Link, useLocation } from '@tanstack/react-router';
import React from 'react';
import { buttonClass } from '@/components/ui';

const noChange = () => () => undefined;

/**
 * Every real page renders only in the browser, so offline the service worker answers any address
 * with the same empty document. Starting empty here too is what lets React take that document over.
 */
export function NotFoundPage() {
	const { pathname } = useLocation();
	const isInBrowser = React.useSyncExternalStore(
		noChange,
		() => true,
		() => false
	);
	if (!isInBrowser) return null;
	return (
		<main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 text-center">
			<title>Page not found · Wireframed</title>
			<h1 className="font-display text-2xl font-semibold">Page not found</h1>
			<p className="text-muted-foreground mt-2 mb-6 text-sm">
				The page <code className="font-mono break-all">{pathname}</code> doesn't exist. It may have been moved or removed.
			</p>
			<Link to="/dashboard" className={buttonClass('primary')}>
				Home
			</Link>
		</main>
	);
}
