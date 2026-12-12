import type { Access, AppInfo, AppJob, Permission } from '@/environment';

/*
 * What an app may do, in the person's words, for the card that asks them and Settings › Apps: one line per permission,
 * the effect on their data, with the developer's reason under it, as Chrome and Notion word theirs. Rust keeps what was
 * allowed by keys, `database:days:read`, which `keyOf` makes the same way.
 */

export interface TPermissionLine {
	/** The keys Rust allows it by, one for each of a database permission's accesses */
	keys: string[];
	/** What it does, with the place it reaches in `subject`, drawn bold */
	text: string;
	subject: string;
	reason: string;
	kind: 'database' | 'network' | 'job';
	/** A job's line's job, by name */
	job?: string;
}

/**
 * The lines of an app's permissions, the database named as `databaseName` gives it, else as the one connected: one per
 * database and one per site. With `withJobs`, as the card that asks for them has them, a line per job with when it runs
 * too; the app's page shows that with the job instead.
 */
export function permissionLines(
	app: AppInfo,
	databaseName: (key: string) => string | null,
	withJobs = false
): TPermissionLine[] {
	const permissions = app.manifest?.permissions ?? [];
	const reads = permissions.some((p) => p.kind === 'database' && p.can.includes('read'));
	const lines: TPermissionLine[] = permissions.map((permission) =>
		line(permission, databaseName, reads)
	);
	for (const job of withJobs ? (app.manifest?.jobs ?? []) : []) {
		const shown = app.jobs.find((entry) => entry.name === job.name);
		lines.push({
			keys: jobKeys(job),
			text: `${shown?.when ?? 'Runs in the background'}:`,
			subject: job.description ?? job.label.toLowerCase(),
			reason: '',
			kind: 'job',
			job: job.name
		});
	}
	return lines;
}

/** The jobs an update made run at times the person didn't allow yet, by name */
export function newJobs(app: AppInfo): string[] {
	if (app.approval.why !== 'widened') {
		return [];
	}
	const pending = new Set(app.approval.newPermissions);
	return (app.manifest?.jobs ?? [])
		.filter((job) => jobKeys(job).some((key) => pending.has(key)))
		.map((job) => job.name);
}

function jobKeys(job: AppJob): string[] {
	return [
		job.schedule != null ? `job:${job.name}:schedule:${job.schedule}` : null,
		job.change != null ? `job:${job.name}:change:${job.change}` : null,
		job.manual ? `job:${job.name}:manual` : null
	].filter((key): key is string => key != null);
}

/** The lines of the permissions not allowed yet, by Rust's keys */
export function newPermissionLines(
	app: AppInfo,
	databaseName: (key: string) => string | null
): TPermissionLine[] {
	const pending = new Set(app.approval.newPermissions);
	const all = permissionLines(app, databaseName);
	if (app.approval.why === 'first' || app.approval.why === 'updated') {
		return all;
	}
	return all.filter((l) => l.keys.some((key) => pending.has(key)));
}

function line(
	permission: Permission,
	databaseName: (key: string) => string | null,
	reads: boolean
): TPermissionLine {
	// One line per site: an app that reads rows and reaches a site can pass them on, which its line says
	if (permission.kind === 'network') {
		const origin = permission.network ?? '';
		return {
			keys: [`network:${origin}`],
			text: reads ? 'Can send what it reads to' : 'Connects to',
			subject: origin.replace(/^https?:\/\//, ''),
			reason: permission.reason,
			kind: 'network'
		};
	}
	const key = permission.database ?? '';
	return {
		keys: permission.can.map((access) => `database:${key}:${access}`),
		text: `${verbs(permission.can)} rows in`,
		subject: databaseName(key) ?? 'the database you connect it to',
		reason: permission.reason,
		kind: 'database'
	};
}

/** "Reads", "Reads and changes", "Reads, changes and adds" */
function verbs(can: readonly Access[]): string {
	const words = (['read', 'update', 'create'] as const)
		.filter((access) => can.includes(access))
		.map((access) => ({ read: 'reads', update: 'changes', create: 'adds' })[access]);
	const text =
		words.length <= 1
			? (words[0] ?? 'reads')
			: `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whether the app may do `access` with its database `key`, by its manifest; the person's Allow is checked apart */
export function mayAccess(app: AppInfo, key: string, access: Access): boolean {
	return (app.manifest?.permissions ?? []).some(
		(permission) =>
			permission.kind === 'database' &&
			permission.database === key &&
			permission.can.includes(access)
	);
}
