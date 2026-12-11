import React from 'react';
import { AppWindowIcon } from '@/components';
import type { AppInfo, AppView as TManifestView } from '@/environment';
import type { TLayout, TLayoutProps } from '../database';
import { blockIcon, isBlockIcon } from '../editor';
import { AppView } from './AppView';

/**
 * A view layout an app adds, such as Habits' Year, as the database module offers it beside Table and Board. Rust works
 * its view out as a table, so its filters and sorts hold, and only the groups' counts are read for it: the app's page
 * asks for the rows it shows itself, with the view's filters and sorts under its own.
 */
export function appLayout(app: AppInfo, view: TManifestView): TLayout {
	const appType = `${app.id}.${view.name}`;
	const icon = view.icon ?? app.manifest?.icon ?? null;
	const View: React.FC<TLayoutProps> = (props) => (
		<AppView appId={app.id} viewName={view.name} appType={appType} layout={props} />
	);
	View.displayName = `AppView(${appType})`;
	return {
		type: 'table',
		appType,
		label: view.label,
		icon: icon != null && isBlockIcon(icon) ? blockIcon(icon) : AppWindowIcon,
		View,
		groups: 'optional',
		subGroups: false,
		newPage: 'groups',
		opensNewPage: false,
		rows: 'groups',
		calculates: false,
		breaksOut: false,
		hasTopLine: false
	};
}
