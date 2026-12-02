import { createState } from 'feature-state';
import { commands, type TodayPage } from '@/environment';
import { isoDay } from '@/lib';
// Note: a type only, the workspace owns this like its versions and tabs
import type { WorkspaceCx } from './WorkspaceCx';

/**
 * Runs the repeating templates, whose pages Rust makes (`templates::repeats` in src-tauri): when the workspace
 * opens, at the next moment one is due and when the window gets focus, such as after the Mac slept. Rust makes each
 * due page once per device and never for missed periods, here and through `kioku mcp` alike.
 */
export class RepeatsCx {
	/** Where today's page of the first template that repeats daily is, made or not, which ⌘J opens */
	readonly $today = createState<string | null>(null);

	private readonly workspace: WorkspaceCx;
	private running: Promise<number> | null = null;
	private nextDue: string | null = null;
	private timer: number | null = null;
	private isMounted = false;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
	}

	mount(): () => void {
		this.isMounted = true;
		this.schedule();
		const onFocus = (): void => void this.run();
		window.addEventListener('focus', onFocus);
		return () => {
			this.isMounted = false;
			window.removeEventListener('focus', onFocus);
			if (this.timer != null) {
				window.clearTimeout(this.timer);
			}
		};
	}

	/** Makes the pages due at `now`, one run at a time, and resolves to how many it made */
	run(now = new Date()): Promise<number> {
		this.running ??= this.makeDue(now).finally(() => {
			this.running = null;
		});
		return this.running;
	}

	/** Today's page of the template that repeats daily as it starts, `null` without one */
	todayPage(now = new Date()): Promise<TodayPage | null> {
		return commands.todayPage(this.workspace.root, localMoment(now));
	}

	private async makeDue(now: Date): Promise<number> {
		let made = 0;
		try {
			const run = await commands.runRepeats(this.workspace.root, localMoment(now));
			this.$today.set(run.today ?? null);
			this.nextDue = run.nextDue ?? null;
			if (run.made.length > 0) {
				await this.workspace.refreshFiles();
				// Today's page may be open from its template, waiting in memory, and takes its file now
				this.workspace.openPages.reload(run.made);
				// The change list follows on its own, so the pages show without waiting for it
				this.workspace.versions.refresh().catch((error: unknown) => console.error(error));
			}
			made = run.made.length;
		} catch (error) {
			// Such as a workspace folder that went away: tried again at focus
			console.error(error);
		}
		this.schedule();
		return made;
	}

	// At the next due moment, and at least every hour, so a changed clock or time zone catches up
	private schedule(): void {
		if (this.timer != null) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
		if (!this.isMounted || this.nextDue == null) {
			return;
		}
		const wait = new Date(this.nextDue).getTime() - Date.now();
		const delay = Math.min(Math.max(wait, 1000), 60 * 60 * 1000);
		this.timer = window.setTimeout(() => void this.run(), delay);
	}
}

/** A local date and time as Rust's repeats read it, `YYYY-MM-DDTHH:MM` */
function localMoment(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, '0');
	return `${isoDay(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
