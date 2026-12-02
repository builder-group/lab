import { createState } from 'feature-state';
import type { FileChange } from '@/environment';
import type { VersionsCx } from '../../workspace';

/**
 * An agent's writes through `kioku mcp` as one activity: agents write in quick bursts, so writes close together are
 * one burst, "Claude Code is editing Daily…" while they come and "Claude Code edited 3 pages" for a moment after the
 * last. Read from the change list, whose entries carry each agent session's last write to a file
 * (`agent_edits::Attribution` in Rust), so nothing new is recorded for it.
 */
export class AgentActivityCx {
	/** The latest burst while it shows, `null` otherwise */
	readonly $burst = createState<TAgentBurst | null>(null);

	private readonly versions: VersionsCx;
	// Each session's last write to each file, as seen, so a refresh without a new write counts nothing
	private seen = new Map<string, number>();
	private idleTimer: number | undefined;
	private endTimer: number | undefined;

	constructor(versions: VersionsCx) {
		this.versions = versions;
	}

	mount(): () => void {
		const unlisten = this.versions.$changes.listen(({ value }) => this.read(value));
		return () => {
			unlisten();
			window.clearTimeout(this.idleTimer);
			window.clearTimeout(this.endTimer);
		};
	}

	private read(changes: FileChange[]): void {
		const now = Date.now();
		const next = new Map<string, number>();
		const writes: { agent: string; path: string; time: number }[] = [];
		for (const change of changes) {
			for (const edit of change.agents.filter((credit) => !credit.outside)) {
				const key = `${edit.session}\u0000${change.path}`;
				next.set(key, edit.time);
				// Only writes of the last moments count, so opening a workspace with older agent edits shows nothing
				const isNew = (this.seen.get(key) ?? 0) < edit.time;
				if (isNew && now - edit.time < RECENT_MS) {
					writes.push({ agent: edit.agent, path: change.path, time: edit.time });
				}
			}
		}
		this.seen = next;
		if (!writes.length) {
			return;
		}
		// Rust gives each write a later time than the one before, so the last is the newest even within a millisecond
		writes.sort((a, b) => a.time - b.time);
		const latest = writes.at(-1);
		if (latest == null) {
			return;
		}
		const burst = this.$burst.get();
		// Another agent's writes start a burst of their own; the latest one shows
		const earlier = burst != null && burst.agent === latest.agent ? burst.paths : [];
		const fromAgent = writes.filter((w) => w.agent === latest.agent).map((w) => w.path);
		const paths = [...earlier.filter((p) => !fromAgent.includes(p)), ...fromAgent];
		this.$burst.set({ agent: latest.agent, paths, latest: latest.path, isActive: true, at: now });
		window.clearTimeout(this.idleTimer);
		window.clearTimeout(this.endTimer);
		this.idleTimer = window.setTimeout(() => {
			const current = this.$burst.get();
			if (current != null) {
				this.$burst.set({ ...current, isActive: false });
			}
			this.endTimer = window.setTimeout(() => this.$burst.set(null), SHOWN_AFTER_MS);
		}, IDLE_MS);
	}
}

export interface TAgentBurst {
	/** The agent's name, such as "Claude Code" */
	agent: string;
	/** The files it wrote in this burst, the latest last */
	paths: string[];
	/** The file it wrote last */
	latest: string;
	/** While writes still come in */
	isActive: boolean;
	/** When the last write was seen, in milliseconds */
	at: number;
}

// A burst ends once no write came for this long, and its summary shows this long after
const IDLE_MS = 3000;
const SHOWN_AFTER_MS = 4000;
// Writes older than this when first seen, such as from before the window opened, aren't news
const RECENT_MS = 30_000;
