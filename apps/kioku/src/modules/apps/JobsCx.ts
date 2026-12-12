import { createState } from 'feature-state';
import { commands, type DueJob, type JobRun } from '@/environment';
import type { WorkspaceCx } from '../workspace';

/**
 * Runs the open workspace's apps' jobs while Kioku is open, one at a time. Rust says which jobs are due and keeps how
 * each run went; this runs them, each in a hidden frame of its app under the same sandbox and API as a block's (see
 * `AppJobs`). It looks for due jobs when the workspace opens, so a schedule missed while Kioku was closed runs once,
 * then every minute, by the window's clock, which an agent's request waits for too; and a short while after files
 * change, for the jobs a change of their database runs. See docs/apps.md.
 */
export class JobsCx {
	/** The runs going now, whose frames `AppJobs` shows */
	readonly $running = createState<readonly TRunning[]>([]);
	private queue: TQueued[] = [];
	private isWorking = false;
	private changed = new Set<string>();
	private changeTimer: number | undefined;

	constructor(private readonly workspace: WorkspaceCx) {}

	/** Looks for due jobs now and every minute, and after changes; returns what stops it */
	mount(): () => void {
		void this.look();
		const timer = window.setInterval(() => void this.look(), LOOK_MS);
		const stopChanges = this.workspace.onFilesChanged((change) => {
			for (const path of change.paths) {
				this.changed.add(path);
			}
			window.clearTimeout(this.changeTimer);
			this.changeTimer = window.setTimeout(() => void this.lookAtChanges(), CHANGE_WAIT_MS);
		});
		return () => {
			window.clearInterval(timer);
			window.clearTimeout(this.changeTimer);
			stopChanges();
			this.queue = [];
		};
	}

	/** Runs the job now, as the app page's Run now does; resolves once the run ended */
	runNow(app: string, job: string): Promise<void> {
		return new Promise((resolve, reject) => {
			this.enqueue([{ app, job, trigger: 'manual' }], { resolve, reject });
		});
	}

	/** The frame of a run says it ended; `ok` false with why it failed */
	end(run: string, ok: boolean, message: string | null): void {
		const running = this.$running.get().find((entry) => entry.ticket.run === run);
		if (running == null) {
			return;
		}
		this.$running.set(this.$running.get().filter((entry) => entry !== running));
		running.end(ok, message);
	}

	private async look(): Promise<void> {
		const due = await commands.dueAppJobs(this.workspace.root, Date.now()).catch(() => []);
		this.enqueue(due);
	}

	private async lookAtChanges(): Promise<void> {
		const paths = [...this.changed];
		this.changed.clear();
		if (paths.length === 0) {
			return;
		}
		const due = await commands.appJobsForChange(this.workspace.root, paths).catch(() => []);
		this.enqueue(due);
	}

	private enqueue(
		jobs: readonly DueJob[],
		done?: { resolve: () => void; reject: (error: unknown) => void }
	): void {
		for (const job of jobs) {
			const isQueued = this.queue.some((q) => q.job.app === job.app && q.job.job === job.job);
			if (isQueued && done == null) {
				continue;
			}
			this.queue.push({ job, done });
		}
		void this.work();
	}

	private async work(): Promise<void> {
		if (this.isWorking) {
			return;
		}
		this.isWorking = true;
		try {
			for (let next = this.queue.shift(); next != null; next = this.queue.shift()) {
				await this.run(next);
			}
		} finally {
			this.isWorking = false;
		}
	}

	private async run(queued: TQueued): Promise<void> {
		const { job, done } = queued;
		const at = Date.now();
		let ticket: JobRun;
		try {
			ticket = await commands.startAppJob(this.workspace.root, job.app, job.job, job.trigger);
		} catch (error) {
			// A scheduled job that stopped being ready since Rust named it waits for its next turn
			done?.reject(error);
			return;
		}
		const ended = await new Promise<{ ok: boolean; message: string | null }>((resolve) => {
			const timer = window.setTimeout(
				() =>
					this.end(
						ticket.run,
						false,
						`It took longer than ${ticket.seconds} seconds and was stopped.`
					),
				ticket.seconds * 1000
			);
			this.$running.set([
				...this.$running.get(),
				{
					ticket,
					end: (ok, message) => {
						window.clearTimeout(timer);
						resolve({ ok, message });
					}
				}
			]);
		});
		await commands
			.finishAppJob(
				this.workspace.root,
				ticket.run,
				at,
				ended.ok ? null : (ended.message ?? 'It failed.'),
				ended.ok ? ended.message : null
			)
			.catch(() => {});
		done?.resolve();
	}
}

/** A run going now: what Rust handed over, and what ends it */
export interface TRunning {
	ticket: JobRun;
	end: (ok: boolean, message: string | null) => void;
}

interface TQueued {
	job: DueJob;
	done: { resolve: () => void; reject: (error: unknown) => void } | undefined;
}

/** How often the window looks for due jobs: a schedule is at least 15 minutes, and an agent's request waits for it */
const LOOK_MS = 60_000;
/** How long after the last change of a burst a change's jobs run, so typing runs them once */
const CHANGE_WAIT_MS = 2000;
