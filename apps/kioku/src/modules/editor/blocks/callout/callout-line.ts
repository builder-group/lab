/** The emoji a callout of each kind shows, like Notion's callout icon */
const CALLOUT_ICONS: Record<string, string> = {
	note: '💡',
	info: 'ℹ️',
	tip: '✅',
	important: '❗️',
	warning: '⚠️',
	caution: '🛑',
	danger: '🛑'
};

/** The emoji a callout shows: its own `{icon=…}`, or its kind's */
export function calloutIcon(attrs: Record<string, unknown>): string {
	const icon = attrs['icon'];
	if (typeof icon === 'string' && icon !== '') {
		return icon;
	}
	const kind = String(attrs['kind']).toLowerCase();
	return CALLOUT_ICONS[kind] ?? CALLOUT_ICONS['note'] ?? '';
}
