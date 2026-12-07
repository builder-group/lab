import React from 'react';
import { CloudOffIcon } from '@/components';
import { fileSize } from '@/lib';
import type { TBlockHost, TFileInfo } from '../../spec';
import { fileIcon, isWebLink, type TFileKind } from './file-kinds';

/** The icon of a kind of file, PDF in red by the block's CSS */
export const FileKindIcon: React.FC<{ kind: TFileKind; className?: string }> = (props) => {
	const { kind, className } = props;
	return React.createElement(fileIcon(kind), { 'aria-hidden': true, className });
};

/**
 * The size of a file beside the page, read from disk through the host whenever its `src` changes; `null` for a web
 * link, a file that isn't there, or while it is read
 */
export function useFileInfo(host: TBlockHost, src: string): TFileInfo | null {
	const [info, setInfo] = React.useState<{ src: string; info: TFileInfo | null } | null>(null);
	const read = host.files?.info;
	React.useEffect(() => {
		if (src === '' || isWebLink(src) || read == null) {
			return;
		}
		let isCurrent = true;
		read(src).then(
			(found) => isCurrent && setInfo({ src, info: found }),
			() => isCurrent && setInfo({ src, info: null })
		);
		return () => {
			isCurrent = false;
		};
	}, [read, src]);
	return info?.src === src ? info.info : null;
}

/**
 * A file's size, Finder's way, and a quiet note when it is too large for GitHub and so stays on this Mac, as a file
 * block shows them after its name
 */
export const FileFacts: React.FC<{ info: TFileInfo | null }> = (props) => {
	const { info } = props;
	if (info == null) {
		return null;
	}
	return (
		<>
			<span className="kioku-file-size">{fileSize(info.size)}</span>
			{info.isOnlyHere ? (
				<span className="kioku-file-badge">
					<CloudOffIcon aria-hidden />
					Only on this Mac · too large for GitHub backup
				</span>
			) : null}
		</>
	);
};
