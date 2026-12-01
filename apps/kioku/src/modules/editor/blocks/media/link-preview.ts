import React from 'react';
import { tellError } from '@/components';
import type { TBlockPartProps, TPreviewFor } from '../../spec';
import { readSettings, writeSettings } from './settings';

/**
 * A bookmark's or an embed's settings, and its preview, fetched once: when the block is made from a link, when its
 * link changes, and on Refresh preview. Opening a page never fetches, so the block shows what its fence holds,
 * offline too. What arrives completes the change that made the block, so Undo takes both back together.
 */
export function useLinkPreview(
	props: TBlockPartProps,
	purpose: TPreviewFor,
	order: readonly string[]
): TLinkPreviewState {
	const { source, setSource, host, isNew, readOnly } = props;
	const settings = React.useMemo(() => readSettings(source), [source]);
	const url = typeof settings['url'] === 'string' ? settings['url'] : '';
	const sourceRef = React.useRef(source);
	React.useLayoutEffect(() => {
		sourceRef.current = source;
	});
	const [loadingFor, setLoadingFor] = React.useState<string | null>(null);
	const startedRef = React.useRef<string | null>(null);

	const load = React.useCallback(
		(next: string, isOwnChange: boolean): void => {
			if (host.linkPreview == null || readOnly) {
				return;
			}
			startedRef.current = next;
			setLoadingFor(next);
			host.linkPreview(next, purpose).then(
				(preview) => {
					if (readSettings(sourceRef.current)['url'] !== next) {
						return;
					}
					const written = writeSettings(
						sourceRef.current,
						{
							title: preview.title,
							description: purpose === 'bookmark' ? preview.description : undefined,
							image: preview.image,
							icon: preview.icon
						},
						order
					);
					setSource(written, { isUndone: isOwnChange });
					setLoadingFor((current) => (current === next ? null : current));
				},
				(error: unknown) => {
					setLoadingFor((current) => (current === next ? null : current));
					tellError("Couldn't load the link's preview", error);
				}
			);
		},
		[host, purpose, order, readOnly, setSource]
	);

	// A block just made from a link, by the paste menu or `/`, fetches its preview once
	const hasPreview = settings['title'] != null || settings['image'] != null;
	React.useEffect(() => {
		if (isNew && url !== '' && !hasPreview && startedRef.current !== url) {
			load(url, false);
		}
	}, [isNew, url, hasPreview, load]);

	return {
		settings,
		url,
		isLoading: loadingFor != null && loadingFor === url,
		setLink: (next) => {
			// A new link drops what the old one's page said, then fetches its own
			setSource(
				writeSettings(
					sourceRef.current,
					{ url: next, title: null, description: null, image: null, icon: null },
					order
				)
			);
			startedRef.current = next;
			load(next, false);
		},
		refresh: () => {
			if (url !== '') {
				load(url, true);
			}
		},
		set: (change) => setSource(writeSettings(sourceRef.current, change, order))
	};
}

export interface TLinkPreviewState {
	settings: Record<string, string | number>;
	url: string;
	/** The preview is on its way */
	isLoading: boolean;
	/** Points the block at another link and fetches its preview */
	setLink: (url: string) => void;
	/** Fetches the preview again, as Refresh preview does, as a change of its own */
	refresh: () => void;
	/** Writes settings, such as a caption or a height */
	set: (change: Record<string, string | number | null | undefined>) => void;
}
