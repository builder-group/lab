import { isTauri } from '@tauri-apps/api/core';
import { createState } from 'feature-state';
import { specta } from '@/environment';
import type { StudioCx } from '@/modules/studio';
import { COMMAND_COPIED_NOTICE, connectedNotice, disconnectedNotice, SERVER_COMMAND_COPIED_NOTICE, type TAgentTool } from './agent-connect';
import { presenceLabel, touchedKeys } from './agent-presence';
import { AgentPresenceCx } from './AgentPresenceCx';
import { runTool, type TToolReply } from './mcp-tools';

/** How long the host waits for a call's answer (`TOOL_TIMEOUT` in `src-tauri/src/modules/mcp/host.rs`) */
export const TOOL_TIMEOUT_MS = 300_000;

const STOPPED_WORDS = 'The person pressed Stop. What was done stays in the project. Tell them where things stand and wait for them before going on.';

/**
 * The app's end of `midimarble mcp`. The host forwards tool calls from its socket as events; they run one at a time
 * against the open project, as the person's own commands do, and the reply goes back to the host.
 */
export class McpCx {
	/** Enable MCP in the Help menu */
	readonly $isEnabled = createState(false);
	/** What each connected agent calls itself, from MCP's `initialize` */
	readonly $clients = createState<readonly string[]>([]);
	/** Whether each agent tool's config lists this app, for the Connect rows */
	readonly $connections = createState<specta.McpConnectionsDto>({ claude: false, codex: false });
	/** The tool whose own command is running; the rows wait for it */
	readonly $connecting = createState<TAgentTool | null>(null);
	/** The agent at work, for the canvas's pill and the Agent button */
	readonly presence = new AgentPresenceCx();
	/** A pointer is down in the window: the person is mid-gesture, so an edit waits */
	isPointerDown = false;

	private queue: Promise<void> = Promise.resolve();
	private runningTools: string[] = [];
	/** When the export an agent started began, so Stop reaches it after its call answered */
	private agentExport: number | null = null;

	constructor(private readonly studio: StudioCx) {}

	mount(): () => void {
		if (!isTauri()) return () => undefined;
		let isMounted = true;
		let stopEvent: (() => void) | null = null;
		let stopClients: (() => void) | null = null;
		const stopWatching = this.watchEdits();
		void this.refreshConnections();
		void specta.events.mcpClientsEvent
			.listen((event) => this.$clients.set(event.payload.clients))
			.then((stop) => {
				if (isMounted) stopClients = stop;
				else stop();
				// Asked once listening, so no client joining meanwhile is missed
				return specta.commands.mcpStatus();
			})
			.then((status) => {
				this.$isEnabled.set(status.isEnabled);
				this.$clients.set(status.clients);
			});
		void specta.events.mcpRequestEvent
			.listen((event) => this.enqueue(event.payload))
			.then((stop) => {
				if (isMounted) stopEvent = stop;
				else stop();
				void specta.commands.mcpFrontEndReady();
			});
		const press = (): void => {
			this.isPointerDown = true;
		};
		const release = (): void => {
			this.isPointerDown = false;
		};
		// A command pasted into Terminal connects from outside the window
		const refresh = (): void => void this.refreshConnections();
		window.addEventListener('focus', refresh);
		window.addEventListener('pointerdown', press, true);
		window.addEventListener('pointerup', release, true);
		window.addEventListener('pointercancel', release, true);
		const stopWatchMode = this.watchModeWhileWorking();
		return () => {
			stopWatchMode();
			isMounted = false;
			stopEvent?.();
			stopClients?.();
			stopWatching();
			this.presence.dispose();
			window.removeEventListener('focus', refresh);
			window.removeEventListener('pointerdown', press, true);
			window.removeEventListener('pointerup', release, true);
			window.removeEventListener('pointercancel', release, true);
		};
	}

	async setEnabled(isEnabled: boolean): Promise<void> {
		if (await this.applyEnabled(isEnabled)) this.studio.notify(isEnabled ? 'MCP is on: agent apps on this Mac can use MidiMarble while it\'s open' : 'MCP is off');
	}

	private async applyEnabled(isEnabled: boolean): Promise<boolean> {
		const result = await specta.commands.mcpSetEnabled(isEnabled);
		if (result.status === 'error') {
			this.studio.notify(`MCP couldn't ${isEnabled ? 'start' : 'stop'}: ${result.error}`, 'error');
			return false;
		}
		this.$isEnabled.set(result.data.isEnabled);
		this.$clients.set(result.data.clients);
		return true;
	}

	/** Reads who lists this app; never waits on an agent tool, since it only reads their config files */
	async refreshConnections(): Promise<void> {
		if (!isTauri()) return;
		const result = await specta.commands.mcpConnections();
		if (result.status === 'ok') this.$connections.set(result.data);
	}

	/** Connect or Disconnect, whichever the row reads. A stale path reads as not connected, so Connect fixes it. */
	async toggleConnection(tool: TAgentTool): Promise<void> {
		if (this.$connecting.get() != null) return;
		const isConnected = this.$connections.get()[tool];
		this.$connecting.set(tool);
		try {
			if (isConnected) await this.disconnect(tool);
			else await this.connect(tool);
		} finally {
			this.$connecting.set(null);
			await this.refreshConnections();
		}
	}

	/** Copy Command for Other Apps */
	async copyServerCommand(): Promise<void> {
		const result = await specta.commands.mcpCopyServerCommand();
		if (result.status === 'error') this.studio.notify(result.error, 'error');
		else this.studio.notify(SERVER_COMMAND_COPIED_NOTICE);
	}

	private async connect(tool: TAgentTool): Promise<void> {
		const result = await specta.commands.mcpConnect(tool);
		if (result.status === 'error') {
			this.studio.notify(result.error, 'error');
			return;
		}
		// A command someone pastes needs MCP on just the same. The one notice says what's next, so turning it on stays quiet.
		if (!(await this.applyEnabled(true))) return;
		this.studio.notify(result.data === 'copied' ? COMMAND_COPIED_NOTICE : connectedNotice(tool));
	}

	private async disconnect(tool: TAgentTool): Promise<void> {
		const result = await specta.commands.mcpDisconnect(tool);
		if (result.status === 'error') this.studio.notify(result.error, 'error');
		else this.studio.notify(result.data === 'copied' ? COMMAND_COPIED_NOTICE : disconnectedNotice(tool));
	}

	/**
	 * Stop on the pill: ends what the agent's running call can end and keeps what's done. A Build Track or Fix stops
	 * between its steps and an export is canceled; a frame already rendering finishes. The call's reply says the person
	 * stopped it, and calls waiting behind it are turned away. A person's own Build Track is theirs to stop.
	 */
	stop(): void {
		this.presence.requestStop();
		if (this.studio.isInAgentStep) {
			this.studio.assist.stopBuild();
			this.studio.patterns.stop();
		}
		if (this.runningTools.includes(EXPORT_CALL) || this.isAgentExportRunning()) this.studio.filmExport.cancel();
	}

	/** Whether the film exporting is one an agent started, which goes on after its call answered */
	private isAgentExportRunning(): boolean {
		const { filmExport } = this.studio;
		return filmExport.isRunning && this.agentExport != null && filmExport.$job.get().startedAt === this.agentExport;
	}

	/**
	 * While an agent's call runs, the person watches: presses and keys that would select or edit are turned away and the
	 * pill nudges toward Stop; scrolling to look around, Space to play and the pill itself still work. One hand on the
	 * track at a time keeps the agent's step its own in Undo, and its selection what it acts on.
	 */
	private watchModeWhileWorking(): () => void {
		const PRESSES = ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'dragstart', 'drop'] as const;
		const turnAway = (event: Event): void => {
			if (!this.presence.isWorking) return;
			if (event.target instanceof Element && event.target.closest('[data-agent-free]') != null) return;
			if (event instanceof KeyboardEvent && event.key === ' ') return; // Space plays; the menu bar's commands ask isPersonCommandAllowed
			event.preventDefault();
			event.stopPropagation();
			if (event.type === 'pointerdown' || event.type === 'keydown') this.presence.nudge();
		};
		const options = { capture: true };
		for (const name of [...PRESSES, 'keydown'] as const) window.addEventListener(name, turnAway, options);
		return () => {
			for (const name of [...PRESSES, 'keydown'] as const) window.removeEventListener(name, turnAway, options);
		};
	}

	/** Whether a person's command may run now: while an agent's call runs only looking, playing and Stop do */
	isPersonCommandAllowed(id: string): boolean {
		if (!this.presence.isWorking) return true;
		const isAllowed = id === 'build.stop' || /^(view|play|workspace|help)\./.test(id);
		if (!isAllowed) this.presence.nudge();
		return isAllowed;
	}

	/** Marks what an agent's call changes, edit by edit, so a Build Track's pieces light up as they land */
	watchEdits(): () => void {
		let before = this.studio.project;
		return this.studio.$history.listen(({ value }) => {
			const present = value?.present ?? null;
			if (present != null && before != null && present !== before && present.id === before.id && this.studio.isInAgentStep) this.presence.touch(touchedKeys(before, present));
			before = present;
		});
	}

	private enqueue(request: specta.McpRequestEvent): void {
		const arrival = { epoch: this.presence.stopEpoch, isStopHeld: this.presence.isStopHeld };
		const arrivedAt = Date.now();
		const respond = async (): Promise<void> => {
			// The host stopped waiting and told the agent; a call that only now gets its turn would land after the agent
			// may have tried again, so it never runs
			if (Date.now() - arrivedAt > TOOL_TIMEOUT_MS) return;
			const reply = await this.answer(request, arrival);
			const sent = await specta.commands.mcpRespond(request.requestId, JSON.stringify(reply));
			if (sent.status === 'error' && import.meta.env.DEV) console.warn('[mcp]', sent.error);
		};
		// Reading the state and stopping a build answer while a long call, such as Build Track, is still running
		if (answersAtOnce(request)) void respond();
		else this.queue = this.queue.then(respond);
	}

	/** Runs one call with the pill up, unless Stop came after it arrived. `arrival` is how things stood when it came in. */
	async answer(request: Pick<specta.McpRequestEvent, 'tool' | 'argumentsJson'>, arrival: { epoch: number; isStopHeld: boolean }): Promise<TToolReply> {
		let args: unknown;
		try {
			args = JSON.parse(request.argumentsJson);
		} catch {
			args = {};
		}
		const label = presenceLabel(request.tool, args, (id) => this.studio.commands.all.find((command) => command.id === id)?.title ?? null);
		if (label == null) return runTool(this.studio, request.tool, args);
		const packagePath = this.studio.$path.get();
		if (arrival.isStopHeld || arrival.epoch !== this.presence.stopEpoch) return { content: [{ type: 'text', text: STOPPED_WORDS }], isError: true, packagePath };

		const epoch = this.presence.stopEpoch;
		const end = this.presence.begin(label);
		const call = callName(request.tool, args);
		this.runningTools.push(call);
		try {
			const reply = await runTool(this.studio, request.tool, args);
			return this.presence.stopEpoch === epoch ? reply : { ...reply, content: [...reply.content, { type: 'text', text: STOPPED_WORDS }] };
		} finally {
			this.runningTools.splice(this.runningTools.indexOf(call), 1);
			// The export answers within seconds and keeps running; Stop still reaches it
			if (call === EXPORT_CALL && this.studio.filmExport.isRunning) this.agentExport = this.studio.filmExport.$job.get().startedAt;
			end();
		}
	}
}

/** The call starting the film export, which Stop cancels */
const EXPORT_CALL = 'run_command:file.export';

/** A tool call by what it runs: `run_command:file.export` for a command, the tool's name otherwise */
function callName(tool: string, args: unknown): string {
	const id = tool === 'run_command' ? (args as { id?: unknown } | null)?.id : null;
	return typeof id === 'string' ? `${tool}:${id}` : tool;
}

/** Reading the state, the build's or the export's progress, and an agent stopping its build, answer while a long call runs; anything else waits its turn */
function answersAtOnce(request: specta.McpRequestEvent): boolean {
	if (request.tool === 'get_state') return true;
	if (request.tool !== 'run_command') return false;
	try {
		const args: unknown = JSON.parse(request.argumentsJson);
		const id = args != null && typeof args === 'object' ? (args as { id?: unknown }).id : null;
		return id === 'build.stop' || id === 'build.status' || id === 'export.status';
	} catch {
		return false;
	}
}
