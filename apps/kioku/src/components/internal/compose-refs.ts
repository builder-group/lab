import React from 'react';

/**
 * One ref callback that sets each of the refs given, with its own cleanup, such as a caller's ref beside a part's own on
 * the same element
 */
export function useComposedRef<GElement>(
	first: React.Ref<GElement> | undefined,
	second: React.Ref<GElement> | undefined,
	third?: React.Ref<GElement>
): React.RefCallback<GElement> {
	return React.useCallback(
		(element: GElement | null) => {
			const cleanups = [first, second, third].map((ref) => setRef(ref, element));
			return () => {
				for (const cleanup of cleanups) {
					cleanup();
				}
			};
		},
		[first, second, third]
	);
}

function setRef<GElement>(
	ref: React.Ref<GElement> | undefined,
	element: GElement | null
): () => void {
	if (typeof ref === 'function') {
		const cleanup = ref(element);
		return typeof cleanup === 'function' ? cleanup : () => ref(null);
	}
	if (ref != null) {
		ref.current = element;
		return () => {
			ref.current = null;
		};
	}
	return () => undefined;
}
