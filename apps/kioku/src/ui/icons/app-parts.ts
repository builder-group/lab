import { LayoutDashboardIcon, SquareSlashIcon, WorkflowIcon, type TIcon } from '@/components';

/** A kind of part an app adds: a block of the `/` menu, a database view's layout, or a job that runs in the background */
export type TAppPartKind = 'block' | 'layout' | 'job';

/**
 * Each kind's one glyph, in the neutral color of other row icons, which the app's page and the `/` menu show beside a
 * part, so its kind reads at a glance; color is kept for the app's own icon and for meaning
 */
export const APP_PART_ICONS = {
	block: SquareSlashIcon,
	layout: LayoutDashboardIcon,
	job: WorkflowIcon
} as const satisfies Record<TAppPartKind, TIcon>;
