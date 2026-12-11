/** `text` with its first letter capitalized, as a label from data in lower case reads in a list */
export function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}
