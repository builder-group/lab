import React from 'react';
import { PopoverLabel, PopoverSeparator } from '@/components';
import { commands, type AppView as TManifestView } from '@/environment';
import type { TLayoutSettingsProps } from '../database';
import { useWorkspace } from '../workspace';
import { SettingsFields } from './SettingsFields';

/**
 * An app's view's settings, its rows of View settings › Layout, as a gallery's Card preview is: the fields its
 * manifest declares under a label naming the layout, so they are found among the view's own rows, kept in the view's
 * `settings:` in database.yaml, so the view shows the same on every device. Rust works out each default and what is
 * missing, as for a block's.
 */
export const ViewSettings: React.FC<TViewSettingsProps> = (props) => {
	const { layout, view, views, properties } = props;
	const workspace = useWorkspace();
	const written = (views.view.settings ?? {}) as Record<string, unknown>;
	const key = JSON.stringify([written, properties.map((p) => p.name)]);
	const [read, setRead] = React.useState<{
		key: string;
		values: Record<string, unknown>;
		missing: string[];
	} | null>(null);
	React.useEffect(() => {
		let isLive = true;
		void commands
			.readAppViewSettings(
				workspace.root,
				layout,
				properties.map((p) => p.name),
				written as never
			)
			.then(
				(next) =>
					isLive &&
					setRead({ key, values: next.values as Record<string, unknown>, missing: next.missing })
			)
			.catch(() => {});
		return () => {
			isLive = false;
		};
		// `key` holds what the read depends on
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [workspace.root, layout, key]);
	if (view.settings.length === 0 || read == null) {
		return null;
	}
	return (
		<>
			<PopoverSeparator />
			<PopoverLabel data-app-layout-settings="">{view.label}</PopoverLabel>
			<SettingsFields
				settings={view.settings}
				values={read.values}
				missing={read.missing}
				databaseOf={() => ({ properties })}
				onChange={(name, value) =>
					views.updateView((v) => {
						const next = Object.fromEntries(
							Object.entries((v.settings ?? {}) as Record<string, unknown>).filter(
								([known]) => known !== name
							)
						);
						const settings = value == null ? next : { ...next, [name]: value };
						return { ...v, settings: Object.keys(settings).length > 0 ? settings : null };
					})
				}
				isReadOnly={false}
			/>
		</>
	);
};

interface TViewSettingsProps extends TLayoutSettingsProps {
	/** The layout's `type:`, `<app id>.<view name>` */
	layout: string;
	view: TManifestView;
}
