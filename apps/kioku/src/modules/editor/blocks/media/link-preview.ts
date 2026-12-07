import React from 'react';
import { tellError } from '@/components';
import type { TBlockHost, TBlockPartProps } from '../../spec';

/**
 * A bookmark's or an embed's settings, and its preview, fetched once: when the block is made from a link, when its
 * link changes, and on Refresh preview. Opening a page never fetches, so the block shows what its fence holds,
 * offline too. What arrives completes the change that made the block, so Undo takes both back together. The fence's
 * YAML is read and written by the format through the host, never here; `fence` is the block's, and what it fetches
 * the preview for.
 */
export function useLinkPreview(
	props: TBlockPartProps,
	fence: 'bookmark' | 'embed'
): TLinkPreviewState {
	const { source, setSource, host, isNew, readOnly } = props;
	const settings = useBlockSettings(host, source);
	const url = settings?.['url'] ?? '';
	const sourceRef = React.useRef(source);
	React.useLayoutEffect(() => {
		sourceRef.current = source;
	});
	const [loadingFor, setLoadingFor] = React.useState<string | null>(null);
	const startedRef = React.useRef<string | null>(null);

	// Each change is written into the text the last one left, one after another
	const writingRef = React.useRef<Promise<void>>(Promise.resolve());
	const write = React.useCallback(
		(
			change: Record<string, string | null>,
			options: { isUndone?: boolean; onlyFor?: string } = {}
		): Promise<void> => {
			const written = writingRef.current.then(async () => {
				const before = sourceRef.current;
				if (options.onlyFor != null) {
					const now = await host.settings.read(before);
					if (now['url'] !== options.onlyFor) {
						return;
					}
				}
				const next = await host.settings.write(fence, before, change);
				sourceRef.current = next;
				setSource(next, { isUndone: options.isUndone });
			});
			writingRef.current = written.catch(() => undefined);
			return written;
		},
		[host, fence, setSource]
	);

	const load = React.useCallback(
		(next: string, isOwnChange: boolean, replacing?: string): void => {
			const preview = host.web?.preview;
			if (preview == null || readOnly) {
				return;
			}
			startedRef.current = next;
			setLoadingFor(next);
			// A bookmark's card shows an image and the site's icon, an embed a poster until its frame loads
			preview(next, fence === 'bookmark' ? 'card' : 'poster', replacing)
				.then((preview) =>
					// Only while the block still links the page it was fetched for
					write(
						{
							title: preview.title,
							...(fence === 'bookmark' ? { description: preview.description } : {}),
							image: preview.image,
							icon: preview.icon
						},
						{ isUndone: isOwnChange, onlyFor: next }
					)
				)
				.then(
					() => setLoadingFor((current) => (current === next ? null : current)),
					(error: unknown) => {
						setLoadingFor((current) => (current === next ? null : current));
						tellError("Couldn't load the link's preview", error);
					}
				);
		},
		[host, fence, readOnly, write]
	);

	// A block just made from a link, by the paste menu or `/`, fetches its preview once
	const hasPreview = settings?.['title'] != null || settings?.['image'] != null;
	React.useEffect(() => {
		if (isNew && url !== '' && !hasPreview && startedRef.current !== url) {
			load(url, false);
		}
	}, [isNew, url, hasPreview, load]);

	const tell = (error: unknown): void => tellError("Couldn't change the block", error);
	return {
		settings,
		url,
		isLoading: loadingFor != null && loadingFor === url,
		setLink: (next) => {
			// A new link drops what the old one's page said, then fetches its own
			startedRef.current = next;
			write({ url: next, title: null, description: null, image: null, icon: null }).then(
				() => load(next, false),
				tell
			);
		},
		// The image the block had makes way for the new one, so its file goes once replaced. Not undone on its own, like
		// any fetch, since Undo would point the block at that file again.
		refresh: () => {
			if (url !== '') {
				const image = settings?.['image'];
				load(url, false, image != null && image !== '' ? image : undefined);
			}
		},
		set: (change) => {
			write(change).catch(tell);
		}
	};
}

export interface TLinkPreviewState {
	/** The block's settings as the format reads its fence, as text; `null` until they are first read */
	settings: Record<string, string> | null;
	url: string;
	/** The preview is on its way */
	isLoading: boolean;
	/** Points the block at another link and fetches its preview */
	setLink: (url: string) => void;
	/** Fetches the preview again, as Refresh preview does, replacing the image it had */
	refresh: () => void;
	/** Writes settings, such as a caption, `null` or `''` removing one */
	set: (change: Record<string, string | null>) => void;
}

/**
 * The settings of the fence `source` as the format reads them, `null` until first read. While a changed source is
 * read, the settings read last stay, so the block keeps showing until they arrive.
 */
function useBlockSettings(host: TBlockHost, source: string): Record<string, string> | null {
	const [read, setRead] = React.useState<Record<string, string> | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		host.settings.read(source).then(
			(settings) => {
				if (isCurrent) {
					setRead(settings);
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [host, source]);
	return read;
}
