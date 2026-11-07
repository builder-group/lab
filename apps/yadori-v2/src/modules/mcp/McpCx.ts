import { createState } from 'feature-state';
import { tAsync } from 'tuple-result';
import type { TCore } from '@/environment/core';
import type { TAgentBridge, TAgentToolCall, TAgentToolReply, THost } from '@/environment/host/types';
import type { ProjectCx } from '@/modules/project/ProjectCx';
import type { TProjectChanges } from './changes';
import { flashChanges } from './flash';
import { runTool, type TAgentRenderer, type TAgentView, type TSelectionRef, type TToolContext } from './mcp-tools';
import { createDomRenderer } from './preview';

const BUSY_WAIT_MS = 2000;
const BUSY_POLL_MS = 50;
const NOTICE_MS = 6000;
const EDIT_SHOWN_MS = 8000;
const ACTIVITY_HOLD_MS = 600;

/**
 * The app's end of `yadori mcp`. The host forwards tool calls from its socket as events. They run one at a time against
 * the open project, through the same commands a person's gestures use, and the reply goes back to the host.
 */
export class McpCx {
	/** What each connected agent calls itself */
	readonly $clients = createState<readonly string[]>([]);
	/** The agent at work right now */
	readonly $activity = createState<TAgentActivity | null>(null);
	/** The agent's latest edit, while it's still the one Undo would take back */
	readonly $lastEdit = createState<TAgentEdit | null>(null);
	readonly $notice = createState<{ text: string; isError: boolean } | null>(null);

	/** A pointer is down in the window, so the person is mid-gesture and an edit waits */
	private isPointerDown = false;
	private queue: Promise<unknown> = Promise.resolve();
	private readonly labels = new WeakMap<TCore.Project, string>();
	private view: TAgentView;
	private readonly renderer: TAgentRenderer;
	private readonly bridge: TAgentBridge | null;
	private activityTimer: ReturnType<typeof setTimeout> | undefined;
	private editTimer: ReturnType<typeof setTimeout> | undefined;
	private noticeTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		private readonly project: ProjectCx,
		host: Pick<THost, 'agent'>,
		renderer?: TAgentRenderer
	) {
		this.bridge = host.agent ?? null;
		this.renderer = renderer ?? createDomRenderer();
		this.view = createLocalView(project);
	}

	/** Hands selection and the canvas in front over to what owns them */
	connectView(view: TAgentView): void {
		this.view = view;
	}

	mount(): () => void {
		const press = (): void => {
			this.isPointerDown = true;
		};
		const release = (): void => {
			this.isPointerDown = false;
		};
		window.addEventListener('pointerdown', press, true);
		window.addEventListener('pointerup', release, true);
		window.addEventListener('pointercancel', release, true);
		// A person's own edit means Undo no longer takes back the agent's, so it stops offering to
		const stopWatching = this.project.$document.listen(({ value }) => {
			if (this.$lastEdit.value != null && value !== this.$lastEdit.value.document) {
				this.$lastEdit.set(null);
			}
		});
		const stopBridge = this.mountBridge();
		return () => {
			stopBridge();
			stopWatching();
			window.removeEventListener('pointerdown', press, true);
			window.removeEventListener('pointerup', release, true);
			window.removeEventListener('pointercancel', release, true);
			clearTimeout(this.activityTimer);
			clearTimeout(this.editTimer);
			clearTimeout(this.noticeTimer);
		};
	}

	private mountBridge(): () => void {
		const bridge = this.bridge;
		if (bridge == null) {
			return () => undefined;
		}
		const stopCalls = bridge.onToolCall((call) => {
			this.queue = this.queue.then(() => this.answerCall(bridge, call));
		});
		const stopClients = bridge.onClients((clients) => {
			this.setClients(clients);
		});
		const stopNotices = bridge.onNotice((notice) => {
			this.notify(notice.text, notice.isError);
		});
		void bridge.clients().then((clients) => {
			this.$clients.set(clients);
		});
		return () => {
			stopCalls();
			stopClients();
			stopNotices();
		};
	}

	private async answerCall(bridge: TAgentBridge, call: TAgentToolCall): Promise<void> {
		// The agent was told it's cancelled when it waited too long, so it must not change anything now
		if (!(await bridge.begin(call.requestId))) {
			return;
		}
		const reply = await this.answer(call.tool, call.arguments, call.client);
		await bridge.respond(call.requestId, reply);
	}

	private setClients(clients: string[]): void {
		const joined = clients.filter((client) => !this.$clients.value.includes(client));
		this.$clients.set(clients);
		for (const client of joined) {
			this.notify(`${clientName(client)} connected`, false);
		}
	}

	/** Runs one call to its end. Public so a test host, with no socket, runs exactly what the app runs. */
	async answer(tool: string, args: unknown, client: string | null): Promise<TAgentToolReply> {
		const isEdit = tool === 'run_command';
		if (isEdit && !(await this.waitForPerson())) {
			return { content: [{ type: 'text', text: 'The person is dragging something right now, so nothing changed. Try again in a moment.' }], isError: true };
		}
		if (isEdit) {
			clearTimeout(this.activityTimer);
			this.$activity.set({ client: clientName(client), label: activityLabel(args) });
		}
		const context: TToolContext = { project: this.project, view: this.view, renderer: this.renderer, bridge: this.bridge, labels: this.labels, clients: this.$clients.value };
		// A failure here must still answer: the agent would wait, and the calls behind it would never run
		const [isOutcomeOk, outcomeErr, outcome] = await tAsync(runTool(context, tool, args));
		if (isEdit) {
			this.activityTimer = setTimeout(() => {
				this.$activity.set(null);
			}, ACTIVITY_HOLD_MS);
		}
		if (!isOutcomeOk) {
			return { content: [{ type: 'text', text: `Yadori hit a problem running ${tool}: ${String(outcomeErr)}` }], isError: true };
		}
		if (tool === '__catalog_changed' && !outcome.reply.isError) {
			const partId = (args as { partId?: string } | null)?.partId ?? 'A part';
			const name = this.project.$catalog.value.flatMap((pack) => pack.parts).find((part) => part.id === partId)?.name ?? partId;
			this.notify(`${clientName(client)} added ${name} to the Catalog`, false);
		}
		if (outcome.edit != null) {
			this.showEdit(clientName(client), outcome.edit);
			this.flash(outcome.edit.changes);
		}
		if (outcome.reversal != null) {
			this.$lastEdit.set(null);
			this.notify(`${clientName(client)}: ${outcome.reversal.label}`, false);
			this.flash(outcome.reversal.changes);
		}
		return outcome.reply;
	}

	/** The pill's Undo: only while the agent's edit is still what Undo would take back */
	undoLastEdit(): void {
		const edit = this.$lastEdit.value;
		if (edit != null && this.project.$document.value === edit.document) {
			this.project.undo();
		}
		this.$lastEdit.set(null);
	}

	dismissNotice(): void {
		this.$notice.set(null);
	}

	private showEdit(client: string, edit: { label: string; document: TCore.Project; changes: TProjectChanges }): void {
		clearTimeout(this.editTimer);
		this.$lastEdit.set({ client, label: edit.label, document: edit.document });
		this.editTimer = setTimeout(() => {
			this.$lastEdit.set(null);
		}, EDIT_SHOWN_MS);
	}

	private flash(changes: TProjectChanges): void {
		// Waits for the canvas to draw the new document, so the light lands on what's there
		requestAnimationFrame(() => {
			flashChanges(this.project.$document.value, changes);
		});
	}

	private notify(text: string, isError: boolean): void {
		clearTimeout(this.noticeTimer);
		this.$notice.set({ text, isError });
		this.noticeTimer = setTimeout(() => {
			this.$notice.set(null);
		}, NOTICE_MS);
	}

	/** False when the person is still busy after a short wait. An agent's edit never joins a person's Undo step. */
	private async waitForPerson(): Promise<boolean> {
		const deadline = Date.now() + BUSY_WAIT_MS;
		while (this.project.isInGesture || this.isPointerDown) {
			if (Date.now() > deadline) {
				return false;
			}
			await new Promise((resolve) => setTimeout(resolve, BUSY_POLL_MS));
		}
		return true;
	}
}

export interface TAgentActivity {
	client: string;
	label: string;
}

export interface TAgentEdit extends TAgentActivity {
	document: TCore.Project;
}

/** Until the window connects its own: kept here, so `selection.set` and `get_state` agree without a window */
function createLocalView(project: ProjectCx): TAgentView {
	let selection: TSelectionRef[] = [];
	return {
		selection: () => selection,
		setSelection: (items) => {
			selection = items;
		},
		activeCanvasId: () => project.$document.value.canvases[0]?.id ?? null
	};
}

function activityLabel(args: unknown): string {
	const { label, name } = (args ?? {}) as { label?: unknown; name?: unknown };
	if (typeof label === 'string' && label.length > 0) {
		return label;
	}
	return typeof name === 'string' ? name : 'Editing';
}

/** A known client by its product name, anything else as it calls itself */
export function clientName(client: string | null): string {
	const lower = (client ?? '').toLowerCase();
	if (lower.includes('claude')) {
		return 'Claude Code';
	}
	if (lower.includes('codex')) {
		return 'Codex';
	}
	return client != null && client.length > 0 ? client : 'An agent';
}
