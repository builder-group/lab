import { toasts } from '@/components';
import {
	addFileBytes,
	commands,
	isErrorKind,
	mediaUrl,
	type FileSize,
	type LinkPreview,
	type PreviewFor
} from '@/environment';
import { fileSize } from '@/lib';
import { assetFolder, imagePath, relativeImagePath } from './media-path';

/** An image to add to a workspace: a file picked in the app's dialog, or its bytes in the browser */
export type TAddedFile = { source: string } | { name: string; bytes: Uint8Array };

/** A file a page links: its size in bytes, and what that means for the workspace's backup */
export interface TFileInfo {
	size: number;
	note: FileSize;
}

/**
 * The files pages link, such as images, PDFs and a bookmark's preview, kept in the folder beside the page and named
 * as the page links them, see `media-path.ts`. What it adds ends in the workspace's `afterWrite`, like every write.
 */
export class WorkspaceMedia {
	constructor(
		private readonly root: string,
		private readonly afterWrite: (paths: readonly string[]) => Promise<void>
	) {}

	/** A URL for an image file in the workspace */
	url(path: string): string {
		return mediaUrl(this.root, path);
	}

	/**
	 * Adds an image for the page or database whose file is `base`, such as an uploaded icon or cover, in the
	 * folder beside the page, and returns how its frontmatter names it
	 */
	async addImage(base: string, file: TAddedFile): Promise<string> {
		const folder = assetFolder(base);
		const path =
			'source' in file
				? await commands.copyFile(this.root, folder, file.source)
				: await addFileBytes(this.root, folder, file.name, file.bytes);
		await this.afterWrite([path]);
		return relativeImagePath(base, path);
	}

	/**
	 * Adds a file pasted, dropped or uploaded into the page whose file is `base`, in the folder beside it, and returns
	 * how the page names it; `null` when it is refused, which a toast says. A large file is added with a note: over
	 * 50 MB it slows every sync, and over GitHub's 100 MB it stays on this Mac, or, while GitHub is the backup, isn't
	 * added at all, since it would stop the backup. See `sync::sizes`.
	 */
	async addFile(base: string, file: File): Promise<string | null> {
		const name = `“${file.name}”`;
		const size = fileSize(file.size);
		const note = await commands.fileSizeForBackup(this.root, file.size);
		if (note === 'tooLarge') {
			toasts.add({
				title: `Couldn't add ${name}`,
				description: `It's ${size}, and GitHub, where this workspace is backed up, takes files up to 100 MB. Keep it outside the workspace, or make it smaller.`,
				type: 'error'
			});
			return null;
		}
		const bytes = new Uint8Array(await file.arrayBuffer());
		const path = await addFileBytes(this.root, assetFolder(base), file.name, bytes);
		await this.afterWrite([path]);
		if (note === 'onlyHere') {
			toasts.add({
				title: `${name} stays only on this Mac`,
				description: `It's ${size}, and GitHub takes files up to 100 MB, so it can't go to a GitHub backup later.`,
				type: 'warning'
			});
		} else if (note === 'large') {
			toasts.add({
				title: `${name} is ${size}`,
				description: 'Large files make every sync slower.'
			});
		}
		return relativeImagePath(base, path);
	}

	/**
	 * What the page at `url` says about itself, for a bookmark, an embed or a mention on the page whose file is `base`,
	 * with its image and icon kept beside the page and named as the page links them, see `link_previews::preview`
	 */
	async linkPreview(
		base: string,
		url: string,
		purpose: PreviewFor,
		replacing?: string
	): Promise<LinkPreview> {
		const old = replacing != null ? imagePath(base, replacing) : null;
		const preview = await commands.linkPreview(this.root, assetFolder(base), url, purpose, old);
		const kept = [preview.image, preview.icon, old].filter((path): path is string => path != null);
		if (kept.length > 0) {
			await this.afterWrite(kept);
		}
		return {
			...preview,
			image: preview.image != null ? relativeImagePath(base, preview.image) : null,
			icon: preview.icon != null ? relativeImagePath(base, preview.icon) : null
		};
	}

	/**
	 * The size of a file the page whose file is `base` links as `src`, and what it means for the backup; `null` for a
	 * file that isn't there
	 */
	async fileInfo(base: string, src: string): Promise<TFileInfo | null> {
		const path = imagePath(base, src);
		if (path == null) {
			return null;
		}
		try {
			const size = await commands.fileSize(this.root, path);
			return { size, note: await commands.fileSizeForBackup(this.root, size) };
		} catch (error) {
			if (isErrorKind(error, 'notFound')) {
				return null;
			}
			throw error;
		}
	}

	/** Opens a file the page whose file is `base` links as `src` in its default app, such as a PDF in Preview */
	async openFile(base: string, src: string): Promise<void> {
		const path = imagePath(base, src);
		if (path != null) {
			await commands.openFile(this.root, path);
		}
	}
}
