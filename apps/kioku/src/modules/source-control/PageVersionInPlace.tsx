import React from 'react';
import { Button, IconButton, PageFrame, XIcon } from '@/components';
import type { Version, VersionFile } from '@/environment';
import { cn } from '@/lib';
import { useWorkspace } from '../workspace';
import { ActorMark } from './ActorMark';
import { authorTint, changeVerb, versionActivity, versionAuthors } from './authors';
import { FileChange } from './FileChange';
import { versionWhen } from './history-days';
import { isFullWidthText } from './ReviewFrame';
import { ShowChanges } from './ShowChanges';
import { usePageVersion } from './use-page-version';
import { useVersion } from './use-review-data';
import { useReviewSettings } from './use-review-settings';

/**
 * A page's version shown in place of the page, as Google Docs and Notion show a version: the page as it was with
 * its changes against the version before marked, under a bar that says who made it and when, with Show changes,
 * "Restore this version" and a close. Escape, the close or picking the current version in the panel's History goes
 * back to the page, which stays open underneath. The page needs `PageRenderContext` around it.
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

	React.useEffect(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			// A menu or dialog open over it takes Escape first
			if (e.key === 'Escape' && !e.defaultPrevented) {
				onClose();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [onClose]);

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
		settings.isShowingChanges,
		'previous'
	);
	const user = workspace.info.user;
	const lead = versionAuthors(version, user)[0];
	const { who } = versionActivity(version, user);
	const isFullWidth = isFullWidthText(shown?.after);
	const tint = authorTint(lead);
	// Restored, the page shows again with the version's text as your edit
	const restoreAndClose = async (): Promise<void> => {
		if (await restore()) {
			onClose();
		}
	};
	return (
		<>
			<div className="sticky top-0 z-20 h-0">
				<div
					className={cn('mx-auto w-full px-12 pt-1.5', !isFullWidth && 'max-w-(--w-page-column)')}
				>
					<div
						role="region"
						aria-label="Version"
						title={version.message}
						className="bg-card shadow-overlay flex h-10 items-center gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) pr-1.5 pl-3 text-sm"
					>
						<span className="flex min-w-0 flex-1 items-center gap-1.5">
							{lead != null ? <ActorMark author={lead} hasTooltip={false} /> : null}
							<span className="text-foreground truncate font-medium">
								{who} {changeVerb(file.from != null ? 'renamed' : file.state)}
							</span>{' '}
							<span className="text-muted-foreground-2 shrink-0 tabular-nums">
								{versionWhen(version.time)}
							</span>
						</span>
						<span className="flex shrink-0 items-center gap-1">
							<ShowChanges
								isOn={settings.isShowingChanges}
								onChange={settings.setShowingChanges}
								compareWith="previous"
							/>
							<Button
								variant="solid"
								intent="accent"
								size="xs"
								disabled={!canRestore}
								title={isSameAsNow ? 'The page is the same as this version' : undefined}
								onClick={() => void restoreAndClose()}
							>
								Restore this version
							</Button>
							<IconButton label="Back to the page" shortcut="Esc" size="xs" onClick={onClose}>
								<XIcon />
							</IconButton>
						</span>
					</div>
				</div>
			</div>
			<PageFrame width={isFullWidth ? 'full' : 'page'} className="pt-14">
				<div style={tint.style} className={tint.className}>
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
				</div>
			</PageFrame>
		</>
	);
};

interface TVersionInPlaceProps {
	version: Version;
	file: VersionFile;
	onClose: () => void;
}
