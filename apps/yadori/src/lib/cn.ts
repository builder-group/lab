import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The type scale's names, so a text size isn't mistaken for a text colour and dropped beside one
const twMerge = extendTailwindMerge({
	extend: {
		theme: {
			text: ['micro', 'label', 'ui', 'body', 'read', 'title', 'head', 'value', 'display']
		}
	}
});

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}
