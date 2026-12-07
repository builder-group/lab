/** Takes the caret and focus from whatever has it, so keys typed next reach no field and no ring stays behind */
export function blurActive(): void {
	const active = document.activeElement;
	if (active instanceof HTMLElement) {
		active.blur();
	}
}
