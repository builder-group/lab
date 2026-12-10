import React from 'react';
import { Button, FloatingBar, FloatingBarLead } from '@/components';
import type { Version, VersionFile } from '@/environment';
import { BAR_PRIORITY, recentTime } from '@/lib';
import { PageFrame } from '@/ui';
import { useWorkspace } from '../../workspace';
import { ActorMark } from '../ActorMark';
import { changeVerb, versionActivity, versionAuthors } from '../authors';
import { FileChange } from '../review/FileChange';
import { useIsFullWidth } from '../review/ReviewFrame';
import { useReviewSettings } from '../review/use-review-settings';
import { useVersion } from '../use-review-data';
import { CompareWith } from './CompareWith';
import { usePageVersion } from './use-page-version';

/**
 * A page's version shown in place of the page, as Google Docs and Notion show a version: the page as it was with
 * its changes against the version before marked, with the floating bar saying who made it and when, Compared with,
 * Restore version and ×. Escape, × or picking the current version in the panel's History goes back to the page,
 * which stays open underneath. The page needs `PageRenderContext` around it.
 */
export const PageVersionInPlace: React.FC<TPageVersionInPlaceProps> = (props) => {
	const { path, versionId, onClose } = props;
	const version = useVersion(versionId, path);
	const file = version?.files[0] ?? null;
	const markRef = React.useRef<HTMLSpanElement>(null);

	// A version starts at its top, and the page comes back where it was scrolled to
	React.useLayoutEffect(() => {
		const scroller = markRef.current?.closest<HTMLElement>('[data-page-scroll]');
		if (scroller == null) {
			return;
		}
		const top = scroller.scrollTop;
		scroller.scrollTop = 0;
		return () => {
			requestAnimationFrame(() => {
				scroller.scrollTop = top;
			});
		};
	}, []);

	return (
		<>
			<span ref={markRef} hidden />
			{version != null && file != null ? (
				<VersionInPlace key={version.id} version={version} file={file} onClose={onClose} />
			) : null}
		</>
	);
};

interface TPageVersionInPlaceProps {
	path: string;
	versionId: string;
	/** Goes back to the page */
	onClose: () => void;
}

const VersionInPlace: React.FC<TVersionInPlaceProps> = (props) => {
	const { version, file, onClose } = props;
	const workspace = useWorkspace();
	const settings = useReviewSettings();
	const { shown, isSameAsNow, canRestore, restore } = usePageVersion(
		version,
		file,
		settings.compareWith
	);
	const user = workspace.info.user;
	const lead = versionAuthors(version, user)[0];
	const { who } = versionActivity(version, user);
	const isFullWidth = useIsFullWidth(shown?.after);
	// Restored, the page shows again with the version's text as your edit
	const restoreAndClose = async (): Promise<void> => {
		if (await restore()) {
			onClose();
		}
	};
	return (
		<>
			<FloatingBar
				label="Version"
				priority={BAR_PRIORITY.version}
				onClose={onClose}
				closeLabel="Back to the page"
			>
				<FloatingBarLead title={version.message}>
					{lead != null ? <ActorMark author={lead} hasTooltip={false} /> : null}
					<span className="truncate">
						{who} {changeVerb(file.from != null ? 'renamed' : file.state)}
					</span>
					<span className="text-subtle shrink-0 tabular-nums">
						{recentTime(version.time * 1000)}
					</span>
				</FloatingBarLead>
				<CompareWith value={settings.compareWith} onChange={settings.setCompareWith} />
				{/* The version's one action at the one weight a version's header gives it, a word on the plate */}
				<Button
					variant="ghost"
					isDisabled={!canRestore}
					title={isSameAsNow ? 'The page is the same as this version' : undefined}
					onClick={() => void restoreAndClose()}
					className="shrink-0"
				>
					Restore version
				</Button>
			</FloatingBar>
			<PageFrame width={isFullWidth ? 'full' : 'page'} className="pt-4">
				{shown != null ? (
					<FileChange
						path={file.path}
						before={shown.before}
						after={shown.after}
						parts={shown.parts}
						settings={{ ...settings, mode: 'page' }}
						changeLabel="Change"
					/>
				) : null}
			</PageFrame>
		</>
	);
};

interface TVersionInPlaceProps {
	version: Version;
	file: VersionFile;
	onClose: () => void;
}
