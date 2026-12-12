import React from 'react';
import { CircleAlertIcon, ShapesIcon, tryOrTell } from '@/components';
import type { TLayoutProps } from '../database';
import { useIsReadOnly, useWorkspace } from '../workspace';
import { AppFrame } from './AppFrame';
import { AppNotice, AppWaits, ConnectNamed } from './AppNotice';
import { useApp, useApps } from './AppsProvider';
import type { TFrameEnv } from './host-api';

/**
 * An app's view of a database, such as Habits' Year, in a view's place beside its table and board: the app's page
 * over the view's rows, its filters and sorts under the app's own, once the database fits the app and the person
 * allowed it here.
 */
export const AppView: React.FC<TAppViewProps> = (props) => {
	const { appId, viewName, appType, layout } = props;
	const app = useApp(appId);
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const apps = useApps();
	const queryRef = React.useRef(layout.query);
	const settingsRef = React.useRef(layout.view.settings);
	React.useEffect(() => {
		queryRef.current = layout.query;
		settingsRef.current = layout.view.settings;
	});
	const view = app?.manifest?.views.find((entry) => entry.name === viewName) ?? null;
	if (app == null || view == null) {
		return (
			<AppNotice
				icon={ShapesIcon}
				title={`Needs the app for ${appType}`}
				why="This view's layout comes from an app this workspace doesn't have. Pick another layout in View settings."
			/>
		);
	}
	const shape = app.manifest?.databases.find((entry) => entry.key === view.database) ?? null;
	const missing = [...new Set((shape?.properties ?? []).map((p) => p.type))].filter(
		(type) => !layout.properties.some((property) => property.type === type)
	);
	if (app.problems.length > 0 || missing.length > 0) {
		return (
			<AppNotice
				icon={CircleAlertIcon}
				tone="error"
				title={`${app.name} can't show ${layout.schema.title}`}
				why={
					app.problems[0]?.message ??
					`${view.label} needs a ${missing.join(' and a ')} property, which this database doesn't have.`
				}
			/>
		);
	}
	const bound = { folder: layout.folder, key: view.database, name: layout.schema.title };
	if (app.approval.state === 'asks' || app.approval.state === 'off') {
		return <AppWaits app={app} databases={[{ folder: bound.folder, name: bound.name }]} />;
	}
	// The view is its database's own, which the app isn't connected to on this device yet
	if (app.approval.state !== 'needsNothing' && !app.approval.databases.includes(bound.folder)) {
		return (
			<ConnectNamed
				app={app}
				database={{ folder: bound.folder, title: bound.name }}
				onConnect={() =>
					void tryOrTell(`Couldn't connect ${app.name}`, () => apps.connect(app.id, bound.folder))
				}
				isReadOnly={isReadOnly}
			/>
		);
	}
	const env: TFrameEnv = {
		workspace,
		app,
		instance: { kind: 'view', name: view.name, view: layout.view.name },
		databases: [{ folder: bound.folder, key: bound.key }],
		readOnly: isReadOnly,
		block: null,
		viewQuery: () => queryRef.current,
		view: { layout: appType, settings: () => settingsRef.current },
		pagePath: layout.thisPath,
		job: null,
		label: view.label
	};
	return (
		<AppFrame
			env={env}
			entry={view.entry}
			fitsContent
			initialHeight={VIEW_HEIGHT}
			title={`${app.name}: ${view.label}`}
			changeKey={JSON.stringify([layout.query, layout.view.settings ?? null])}
		/>
	);
};

interface TAppViewProps {
	appId: string;
	viewName: string;
	appType: string;
	layout: TLayoutProps;
}

const VIEW_HEIGHT = 360;
