import React from 'react';
import { Button } from '@/components/ui';

interface InstallEvent extends Event {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: string }>;
}

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
	window.addEventListener('beforeinstallprompt', (event) => {
		event.preventDefault();
		deferred = event as InstallEvent;
		for (const listener of listeners) listener();
	});
}

const isIos = (): boolean => /iPhone|iPad|iPod/i.test(navigator.userAgent);
const isInstalled = (): boolean => window.matchMedia?.('(display-mode: standalone)').matches === true;

/** Adding the app to a home screen or desktop. Safari has no prompt, so it gets the steps. */
export function InstallSection() {
	const [, refresh] = React.useReducer((count: number) => count + 1, 0);
	const [installed, setInstalled] = React.useState(isInstalled);
	React.useEffect(() => {
		listeners.add(refresh);
		return () => {
			listeners.delete(refresh);
		};
	}, []);
	const install = async () => {
		if (!deferred) return;
		await deferred.prompt();
		const { outcome } = await deferred.userChoice;
		deferred = null;
		if (outcome === 'accepted') setInstalled(true);
		refresh();
	};
	return (
		<section aria-labelledby="install-title">
			<h2 id="install-title" className="font-display text-lg font-semibold">
				Install Wireframed
			</h2>
			<p className="text-muted-foreground mb-4 text-sm">Add Wireframed to your home screen for a faster, full-screen, app-like experience. No app store required.</p>
			{installed ? <p className="text-sm">Installed. Open it from your home screen.</p> : null}
			{!installed && deferred ? (
				<Button variant="primary" onClick={() => void install()}>
					Install Wireframed
				</Button>
			) : null}
			{!installed && !deferred && isIos() ? (
				<div className="text-sm">
					<p className="mb-1 font-medium">Three quick taps in Safari:</p>
					<ol className="list-inside list-decimal space-y-1">
						<li>
							Tap the <strong>Share</strong> button at the bottom of Safari.
						</li>
						<li>
							Scroll down and tap <strong>Add to Home Screen</strong>.
						</li>
						<li>
							Tap <strong>Add</strong> in the top right. Wireframed will appear on your home screen.
						</li>
					</ol>
					<p className="text-muted-foreground mt-2 text-xs">This only works in Safari, not inside Chrome, Instagram, or other in-app browsers.</p>
				</div>
			) : null}
			{!installed && !deferred && !isIos() ? <p className="text-muted-foreground text-sm">Your browser hasn't offered to install this yet. Look for an install button in its address bar, or come back here after using the app for a little while.</p> : null}
		</section>
	);
}
