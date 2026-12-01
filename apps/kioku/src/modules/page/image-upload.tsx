import { open } from '@tauri-apps/plugin-dialog';
import React from 'react';
import { tellError } from '@/components';
import { isNative } from '@/environment';
import { useWorkspace } from '../workspace';

const EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'];

/**
 * Picks an image and adds it beside the page or database whose file is `base`, then calls `onAdded` with how its
 * frontmatter names it. The app picks through its file dialog; the browser through a file input, which `input`
 * renders and which must stay mounted while the browser's own dialog is open, so not inside a popover.
 */
export function useImageUpload(
	base: string,
	label: string,
	onAdded: (value: string) => void
): { pick: () => void; input: React.ReactNode } {
	const workspace = useWorkspace();
	const inputRef = React.useRef<HTMLInputElement>(null);

	const add = async (file: Parameters<typeof workspace.media.addImage>[1]): Promise<void> => {
		try {
			onAdded(await workspace.media.addImage(base, file));
		} catch (error) {
			tellError("Couldn't add the image", error);
		}
	};

	const pick = (): void => {
		if (!isNative) {
			inputRef.current?.click();
			return;
		}
		void open({ multiple: false, filters: [{ name: 'Images', extensions: EXTENSIONS }] }).then(
			(source) => (typeof source === 'string' ? add({ source }) : undefined)
		);
	};

	const input = isNative ? null : (
		<input
			ref={inputRef}
			type="file"
			hidden
			aria-label={label}
			accept={EXTENSIONS.map((e) => `.${e}`).join(',')}
			onChange={(e) => {
				const file = e.currentTarget.files?.[0];
				e.currentTarget.value = '';
				if (file != null) {
					void file
						.arrayBuffer()
						.then((buffer) => add({ name: file.name, bytes: new Uint8Array(buffer) }));
				}
			}}
		/>
	);
	return { pick, input };
}
