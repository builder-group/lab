import React from 'react';
import { tellError } from '@/components';
import type { TBlockPartProps } from '../../spec';

/**
 * A bookmark's or an embed's link, and its preview, fetched once: when the block is made from a link, when its link
 * changes, and on Refresh preview. Opening a page never fetches, so the block shows what the file holds, offline too.
 * What arrives completes the change that made the block, so it is no step of its own for Undo.
 */
export function useLinkPreview(props: TBlockPartProps, show: 'card' | 'embed'): TLinkPreviewState {
	const { attrs, setAttrs, host, isNew, readOnly } = props;
	const url = String(attrs['src'] ?? '');
	const urlRef = React.useRef(url);
	React.useLayoutEffect(() => {
		urlRef.current = url;
	});
	const [loadingFor, setLoadingFor] = React.useState<string | null>(null);
	const startedRef = React.useRef<string | null>(null);

	const load = React.useCallback(
		(next: string, replacing?: string): void => {
			const preview = host.web?.preview;
			if (preview == null || readOnly) {
				return;
			}
			startedRef.current = next;
			setLoadingFor(next);
			// A bookmark's card shows an image and the site's icon, an embed a poster until its frame loads
			preview(next, show === 'card' ? 'card' : 'poster', replacing)
				.then(
					({ title, description, image, icon }) => {
						// Only while the block still links the page it was fetched for
						if (urlRef.current === next) {
							setAttrs(
								show === 'card'
									? { name: title, title: description, image, icon }
									: { name: title, image },
								{ isUndone: false }
							);
						}
					},
					(error: unknown) => tellError("Couldn't load the link's preview", error)
				)
				.finally(() => setLoadingFor((current) => (current === next ? null : current)));
		},
		[host, show, readOnly, setAttrs]
	);

	// A block just made from a link, by the paste menu or `/`, fetches its preview once
	const hasPreview = (attrs['name'] ?? '') !== '' || (attrs['image'] ?? '') !== '';
	React.useEffect(() => {
		if (isNew && url !== '' && !hasPreview && startedRef.current !== url) {
			load(url);
		}
	}, [isNew, url, hasPreview, load]);

	return {
		url,
		isLoading: loadingFor != null && loadingFor === url,
		setLink: (next) => {
			// A new link drops what the old one's page said, then fetches its own
			urlRef.current = next;
			setAttrs({ src: next, name: null, title: null, image: null, icon: null });
			load(next);
		},
		// The image the block had makes way for the new one, so its file goes once replaced
		refresh: () => {
			if (url !== '') {
				const image = attrs['image'];
				load(url, typeof image === 'string' && image !== '' ? image : undefined);
			}
		}
	};
}

/** The host a card names for `url`, without `www.`; text that is no web address stays as it is */
export function hostOf(url: string): string {
	try {
		const { protocol, hostname } = new URL(url.trim());
		return protocol === 'https:' || protocol === 'http:' ? hostname.replace(/^www\./, '') : url;
	} catch {
		return url;
	}
}

export interface TLinkPreviewState {
	url: string;
	/** The preview is on its way */
	isLoading: boolean;
	/** Points the block at another link and fetches its preview */
	setLink: (url: string) => void;
	/** Fetches the preview again, as Refresh preview does, replacing the image it had */
	refresh: () => void;
}
