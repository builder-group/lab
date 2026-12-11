/*
 * Kioku's shell around an app's page, served at /_kioku/shell.js. The window frames the shell, the shell frames the
 * app's page with `sandbox="allow-scripts"`, and the shell's policy allows framing only the app's own files, so the
 * page can't navigate its frame to another site with data in the address. The window hands the shell a MessagePort,
 * which the shell passes on to the page once it has loaded, and again after the page reloads.
 */
(() => {
	'use strict';
	const entry = new URLSearchParams(location.search).get('entry') ?? '';
	let port = null;
	let frame = null;
	let isLoaded = false;

	function deliver() {
		if (port != null && frame != null && isLoaded && frame.contentWindow != null) {
			frame.contentWindow.postMessage({ kioku: 'connect', api: 1 }, '*', [port]);
			port = null;
		}
	}

	window.addEventListener('message', (event) => {
		const data = event.data;
		if (
			event.source !== window.parent ||
			data == null ||
			data.kioku !== 'connect' ||
			event.ports[0] == null
		) {
			return;
		}
		port = event.ports[0];
		deliver();
	});

	document.addEventListener('DOMContentLoaded', () => {
		frame = document.createElement('iframe');
		frame.setAttribute('sandbox', 'allow-scripts');
		frame.setAttribute('title', 'App');
		let loads = 0;
		frame.addEventListener('load', () => {
			loads += 1;
			isLoaded = true;
			if (loads > 1) {
				// The page loaded again, such as by a reload of its own, and asks the window for a new port
				window.parent.postMessage({ kioku: 'loaded' }, '*');
				return;
			}
			deliver();
		});
		frame.src = entry;
		document.body.append(frame);
	});
})();
