import React from 'react';
import { commands } from '@/environment';
import type { TPageFile } from './page-file';

/**
 * A page's `text` as Rust splits it, see `read_page_file`, for showing a text that isn't an open page's, such as a
 * version in review. `null` for no text, and until Rust answered for a text just given.
 */
export function usePageFile(text: string | null | undefined): TPageFile | null {
	const [read, setRead] = React.useState<{ text: string; file: TPageFile } | null>(null);
	React.useEffect(() => {
		if (text == null) {
			return;
		}
		let isCurrent = true;
		commands.readPageFile(text).then(
			(file) => isCurrent && setRead({ text, file }),
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [text]);
	return text != null && read?.text === text ? read.file : null;
}
