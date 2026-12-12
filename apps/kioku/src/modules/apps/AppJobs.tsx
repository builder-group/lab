import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type AppLogEntry } from '@/environment';
import { useWorkspace } from '../workspace';
import { contextOf, schemeShown } from './AppFrame';
import { useApps } from './AppsProvider';
import { answer, type TFrameEnv } from './host-api';
import type { JobsCx, TRunning } from './JobsCx';

/**
 * The frames of the jobs running now, out of sight: each is its app's page for the job, `/.job/<entry>`, in Kioku's
 * shell, with the same port and calls as a block's frame, answered by `host-api.ts` with the run's id, so Rust
 * credits its writes to the app and keeps it to the run's limits. The runtime in it says when the job is done.
 */
export const AppJobs: React.FC<{ jobs: JobsCx }> = (props) => {
	const { jobs } = props;
	const running = useFeatureState(jobs.$running);
	return (
		<div aria-hidden className="pointer-events-none fixed size-0 overflow-hidden opacity-0">
			{running.map((entry) => (
				<JobFrame key={entry.ticket.run} running={entry} jobs={jobs} />
			))}
		</div>
	);
};

const JobFrame: React.FC<{ running: TRunning; jobs: JobsCx }> = (props) => {
	const { running, jobs } = props;
	const { ticket } = running;
	const workspace = useWorkspace();
	const apps = useApps();
	const frameRef = React.useRef<HTMLIFrameElement>(null);
	const portRef = React.useRef<MessagePort | null>(null);

	const envOf = React.useCallback((): TFrameEnv | null => {
		const app = apps.app(ticket.app);
		if (app == null) {
			return null;
		}
		return {
			workspace,
			app,
			instance: { kind: 'job', name: ticket.job, trigger: ticket.trigger },
			databases: ticket.databases.flatMap((database) =>
				database.folder != null ? [{ key: database.key, folder: database.folder }] : []
			),
			readOnly: false,
			block: null,
			viewQuery: null,
			view: null,
			pagePath: null,
			job: { run: ticket.run, settings: ticket.settings },
			label: ticket.label
		};
	}, [apps, workspace, ticket]);

	const connect = (): void => {
		const frame = frameRef.current;
		const env = envOf();
		if (frame?.contentWindow == null || env == null) {
			jobs.end(ticket.run, false, 'The app is gone.');
			return;
		}
		portRef.current?.close();
		const channel = new MessageChannel();
		const port = channel.port1;
		portRef.current = port;
		port.onmessage = (event: MessageEvent) => {
			const message = event.data as TJobMessage;
			if (message.type === 'hello') {
				void contextOf(env).then((context) => port.postMessage({ type: 'context', context }));
			} else if (message.type === 'call') {
				void answer(env, message.method, message.params).then((result) =>
					port.postMessage({ type: 'result', id: message.id, result })
				);
			} else if (message.type === 'log') {
				void commands.appLog(workspace.root, ticket.app, message.entries).catch(() => {});
			} else if (message.type === 'done') {
				jobs.end(ticket.run, message.ok, message.message);
			}
		};
		frame.contentWindow.postMessage({ kioku: 'connect', api: 1 }, '*', [channel.port2]);
	};

	React.useEffect(() => () => portRef.current?.close(), []);

	return (
		<iframe
			ref={frameRef}
			title={`${ticket.label}, running`}
			src={`${ticket.url}&scheme=${schemeShown()}`}
			// The shell is Kioku's, on the loopback server's origin, never the window's, see AppFrame
			// eslint-disable-next-line @eslint-react/dom-no-unsafe-iframe-sandbox
			sandbox="allow-scripts allow-same-origin"
			referrerPolicy="no-referrer"
			data-job={`${ticket.app}.${ticket.job}`}
			onLoad={connect}
		/>
	);
};

type TJobMessage =
	| { type: 'hello' }
	| { type: 'call'; id: number; method: string; params: unknown }
	| { type: 'log'; entries: AppLogEntry[] }
	| { type: 'done'; ok: boolean; message: string | null }
	| { type: 'height' };
