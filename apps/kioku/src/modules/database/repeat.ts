import type { TRepeat } from './template-settings';
import type { TPeriod } from '../workspace';

/** A repeat in words, like Notion's: "Every week on Monday and Thursday at 08:00" */
export function describeRepeat(repeat: TRepeat): string {
	const on =
		repeat.every === 'week'
			? ` on ${listOf((repeat.weekdays ?? ['monday']).map((d) => d[0]?.toUpperCase() + d.slice(1)))}`
			: repeat.every === 'month'
				? ` on the ${ordinal(repeat.day ?? 1)}`
				: '';
	return `Every ${repeat.every}${on}${repeat.at != null ? ` at ${repeat.at}` : ''}`;
}

/** Page names when a repeat has no `title:`, as `templates::periods::default_title` in src-tauri names them */
export const DEFAULT_TITLES: Record<TPeriod, string> = {
	day: '{{date:iso}}',
	week: '{{week}}',
	month: '{{month}}',
	quarter: '{{quarter}}',
	year: '{{year}}'
};

function listOf(items: string[]): string {
	return items.length <= 1
		? (items[0] ?? '')
		: `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function ordinal(n: number): string {
	const suffix =
		n % 10 === 1 && n !== 11
			? 'st'
			: n % 10 === 2 && n !== 12
				? 'nd'
				: n % 10 === 3 && n !== 13
					? 'rd'
					: 'th';
	return `${n}${suffix}`;
}
