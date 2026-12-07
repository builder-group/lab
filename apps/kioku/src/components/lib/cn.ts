import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The app's own type sizes beyond Tailwind's scale, so `text-value` replaces `text-sm` rather than a text color
const twMerge = extendTailwindMerge({ extend: { theme: { text: ['value'] } } });

export function cn(...inputs: ClassValue[]): string {
	return twMerge(clsx(inputs));
}
