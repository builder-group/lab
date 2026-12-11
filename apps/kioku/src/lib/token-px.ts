/** A length token of the root in px, as the browser works it out, so a token written as a calc reads as its length */
export function tokenPx(name: string): number {
	const probe = document.createElement('div');
	probe.style.cssText = `position:absolute;visibility:hidden;width:var(${name})`;
	document.body.append(probe);
	const width = probe.getBoundingClientRect().width;
	probe.remove();
	return width;
}
