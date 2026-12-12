/*
 * Kioku's shell around an app's page, served at /_kioku/shell.js. The window frames the shell, the shell frames the
 * app's page with `sandbox="allow-scripts"`, and the shell's policy allows framing only the app's own files, so the
 * page can't navigate its frame to another site with data in the address. The window hands the shell a MessagePort,
 * which the shell passes on to the page once it has loaded, and again after the page reloads.
 *
 * Each frame's `color-scheme` matches the window's theme, `scheme=` in its address and then the window's messages, as
 * WebKit paints an opaque canvas behind a frame whose page has another scheme than the frame's element.
 */
(() => {
	'use strict';
	const query = new URLSearchParams(location.search);
	const entry = query.get('entry') ?? '';
	let scheme = query.get('scheme') === 'dark' ? 'dark' : 'light';
	document.documentElement.style.colorScheme = scheme;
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
		if (event.source !== window.parent || data == null) {
			return;
		}
		if (data.kioku === 'scheme' && (data.scheme === 'light' || data.scheme === 'dark')) {
			scheme = data.scheme;
			document.documentElement.style.colorScheme = scheme;
			return;
		}
		if (data.kioku !== 'connect' || event.ports[0] == null) {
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
		// The page takes the scheme first thing, before Kioku's context says the theme
		frame.src = `${entry}?scheme=${scheme}`;
		document.body.append(frame);
	});
})();
