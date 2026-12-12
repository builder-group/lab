import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Badge,
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	tryOrTell
} from '@/components';
import type { AppInfo, AppPackage } from '@/environment';
import { AppMark } from './AppMark';
import { useApps } from './AppsProvider';
import { permissionLines } from './permissions';

/*
 * The one sheet that adds an app from a `.kiokuapp` file, as a browser's Add extension does: its icon, name, author
 * and description, what it adds and what it can do, each permission in the person's words with the developer's
 * reason. Add and allow writes its folder as the person's change and allows it on this device in one step; Cancel
 * adds nothing. An app of the same id shows as an update, from its version to the new one, with what is new marked.
 * A file Rust refuses says why. See docs/apps.md.
 */
export const AddAppSheet: React.FC = () => {
	const apps = useApps();
	const adding = useFeatureState(apps.$adding);
	const [isBusy, setIsBusy] = React.useState(false);
	const close = (): void => apps.$adding.set(null);
	const read = adding?.package ?? null;
	const add = (): void => {
		if (read == null) {
			return;
		}
		setIsBusy(true);
		void tryOrTell(`Couldn't add ${read.manifest.name}`, () => apps.addPackage()).finally(() =>
			setIsBusy(false)
		);
	};
	return (
		<Dialog open={adding != null} onOpenChange={(open) => !open && close()}>
			<DialogContent className="max-w-lg" data-add-app="">
				{read != null ? (
					<PackageShown read={read} />
				) : (
					<DialogHeader>
						<DialogTitle>Can't add this app</DialogTitle>
						<DialogDescription className="select-text">
							{adding?.name}: {adding?.refusal}
						</DialogDescription>
					</DialogHeader>
				)}
				<DialogFooter>
					<Button variant="ghost" onClick={close}>
						{read != null ? 'Cancel' : 'OK'}
					</Button>
					{read != null ? (
						<Button variant="default" intent="primary" isDisabled={isBusy} onClick={add}>
							{read.update != null ? 'Update and allow' : 'Add and allow'}
						</Button>
					) : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};

const PackageShown: React.FC<{ read: AppPackage }> = (props) => {
	const { read } = props;
	const { manifest, update } = read;
	// The permission lines are worded for an app as it would be, with no database connected yet
	const shown = asApp(read);
	const lines = permissionLines(shown, () => null, true);
	const fresh = new Set(update?.newPermissions ?? []);
	const newParts = new Set(update?.newParts ?? []);
	const adds = [
		...manifest.blocks.map((block) => ({
			key: `block:${block.name}`,
			label: block.label,
			kind: 'Block'
		})),
		...manifest.views.map((view) => ({
			key: `view:${view.name}`,
			label: view.label,
			kind: 'Database layout'
		})),
		...manifest.jobs.map((job) => ({
			key: `job:${job.name}`,
			label: job.label,
			kind: 'Background job'
		}))
	];
	const meta = [
		update != null
			? `Version ${update.fromVersion} → ${manifest.version}`
			: `Version ${manifest.version}`,
		manifest.author != null ? `by ${manifest.author}` : null
	]
		.filter((part) => part != null)
		.join(' · ');
	return (
		<>
			<DialogHeader>
				<div className="flex items-start gap-3">
					<AppMark app={shown} size="xl" />
					<div className="flex min-w-0 flex-col gap-1">
						<DialogTitle className="self-start">
							{update != null ? `Update ${manifest.name}?` : `Add ${manifest.name}?`}
						</DialogTitle>
						<p className="text-muted text-xs">{meta}</p>
						<DialogDescription>{manifest.description}</DialogDescription>
					</div>
				</div>
			</DialogHeader>
			<DialogBody
				// size: an app of many permissions scrolls its list, keeping the sheet's buttons in view on a small window
				className="max-h-[50vh] overflow-y-auto"
			>
				{adds.length > 0 ? (
					<section className="flex flex-col gap-1.5">
						<h3 className="text-muted text-xs font-semibold">Adds</h3>
						<ul className="flex flex-col gap-1 text-sm">
							{adds.map((part) => (
								<li key={part.key} className="flex items-center gap-2">
									<span className="text-base-content">{part.label}</span>
									<span className="text-muted">{part.kind}</span>
									{newParts.has(part.key) ? (
										<Badge variant="tint" color="warning">
											New
										</Badge>
									) : null}
								</li>
							))}
						</ul>
					</section>
				) : null}
				<section className="flex flex-col gap-1.5">
					<h3 className="text-muted text-xs font-semibold">Can</h3>
					{lines.length === 0 ? (
						<p className="text-sm">Nothing beyond its own blocks.</p>
					) : (
						<ul className="flex flex-col gap-2 text-sm">
							{lines.map((line) => (
								<li key={`${line.kind}:${line.keys.join(',')}`} data-permission={line.kind}>
									<span className="text-base-content flex items-center gap-2">
										{line.text} {line.subject}
										{line.keys.some((key) => fresh.has(key)) ? (
											<Badge variant="tint" color="warning">
												New
											</Badge>
										) : null}
									</span>
									{line.reason !== '' ? (
										<span className="text-muted text-xs">{line.reason}</span>
									) : null}
								</li>
							))}
						</ul>
					)}
				</section>
			</DialogBody>
		</>
	);
};

/** The package as the app it would be, for the parts that draw an app: its mark and its permission lines */
function asApp(read: AppPackage): AppInfo {
	return {
		id: read.id,
		folder: `.kioku/apps/${read.id}`,
		manifest: read.manifest,
		name: read.manifest.name,
		icon: read.icon,
		problems: [],
		hash: '',
		approval: { state: 'asks', why: 'first', newPermissions: [], databases: [] },
		jobs: read.manifest.jobs.map((job) => ({
			name: job.name,
			label: job.label,
			description: job.description,
			when: read.whens[job.name] ?? 'Runs in the background',
			manual: job.manual,
			state: 'needsSetup',
			missing: [],
			databases: [],
			settings: {},
			last: null,
			running: false
		})),
		secrets: [],
		settings: {},
		missingSettings: []
	};
}

/** The file names Kioku takes as apps */
export const PACKAGE_EXTENSION = '.kiokuapp';

/**
 * Opens the Add app sheet for a `.kiokuapp` file dropped anywhere on the window, ahead of what is under it, and keeps
 * a file dropped where nothing takes it from opening in place of Kioku
 */
export function useAppFileDrop(): void {
	const apps = useApps();
	React.useEffect(() => {
		const onDragOver = (event: DragEvent): void => {
			if (!event.defaultPrevented && event.dataTransfer?.types.includes('Files') === true) {
				event.preventDefault();
			}
		};
		const onDropFirst = (event: DragEvent): void => {
			const file = [...(event.dataTransfer?.files ?? [])].find((f) =>
				f.name.toLowerCase().endsWith(PACKAGE_EXTENSION)
			);
			if (file == null) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			void file
				.arrayBuffer()
				.then((buffer) =>
					apps.openPackage({ path: null, bytes: [...new Uint8Array(buffer)] }, file.name)
				);
		};
		const onDropLast = (event: DragEvent): void => {
			if (!event.defaultPrevented && (event.dataTransfer?.files.length ?? 0) > 0) {
				event.preventDefault();
			}
		};
		window.addEventListener('dragover', onDragOver);
		window.addEventListener('drop', onDropFirst, true);
		window.addEventListener('drop', onDropLast);
		return () => {
			window.removeEventListener('dragover', onDragOver);
			window.removeEventListener('drop', onDropFirst, true);
			window.removeEventListener('drop', onDropLast);
		};
	}, [apps]);
}
