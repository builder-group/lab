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

/** `{icon=none}`, a callout without an emoji, as Notion's icon picker's Remove leaves one */
export const NO_CALLOUT_ICON = 'none';

/** The emoji a callout shows: its own `{icon=…}`, none for `{icon=none}`, or its kind's */
export function calloutIcon(attrs: Record<string, unknown>): string {
	const icon = attrs['icon'];
	if (icon === NO_CALLOUT_ICON) {
		return '';
	}
	if (typeof icon === 'string' && icon !== '') {
		return icon;
	}
	const kind = String(attrs['kind']).toLowerCase();
	return CALLOUT_ICONS[kind] ?? CALLOUT_ICONS['note'] ?? '';
}
