import { createState } from 'feature-state';
import { serializeProject, type TCore } from '@/environment/core';
import type { TRecoveryBridge, TRecoveryOffer } from '@/environment/host/types';
import type { ProjectCx } from './ProjectCx';

/** At most this much work can go with a crash. Copying only happens when something changed, so an idle window does nothing. */
export const RECOVERY_INTERVAL_MS = 5000;

/**
 * Keeps a copy of unsaved work apart from the person's file, and offers what an app that went before it could ask left behind.
 * It never writes to the person's file: a restored copy comes back as unsaved changes, and it's theirs to save.
 */
export class RecoveryCx {
	/** What another run of the app left behind, newest first, until the person answers each one */
	readonly $offers = createState<TRecoveryOffer[]>([]);

	/** The document last copied, or null when no copy of this window's is kept */
	private copied: TCore.Project | null = null;
	/** Answered while work is on its way, as a write finishing late mustn't leave a copy behind a save */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly project: ProjectCx,
		private readonly bridge: TRecoveryBridge
	) {}

	mount(): () => void {
		const timer = setInterval(() => {
			this.tick();
		}, RECOVERY_INTERVAL_MS);
		const stopDirty = this.project.$isDirty.listen(({ value }) => {
			if (!value) {
				this.clear();
			}
		});
		void this.bridge.offers().then((offers) => {
			this.$offers.set(offers);
		});
		return () => {
			clearInterval(timer);
			stopDirty();
		};
	}

	/** Copies what's changed. Public so tests needn't wait, and so a restored copy is kept at once. */
	tick(): Promise<unknown> {
		const document = this.project.$document.value;
		if (!this.project.$isDirty.value || this.project.isInGesture || document === this.copied) {
			return this.queue;
		}
		const [isTextOk, , text] = serializeProject(document);
		if (!isTextOk) {
			return this.queue;
		}
		this.copied = document;
		return this.enqueue(() => this.bridge.write(this.project.$documentName.value, this.project.$filePath.value, text));
	}

	/** The work was saved or the person discarded it */
	clear(): Promise<unknown> {
		this.copied = null;
		return this.enqueue(() => this.bridge.clear());
	}

	/** Brings a copy back as unsaved changes, asking first if this window has unsaved work of its own */
	async restore(id: string): Promise<boolean> {
		const offer = this.$offers.value.find((candidate) => candidate.id === id);
		if (offer == null) {
			return false;
		}
		let isRestored = false;
		await this.project.whenSafe(async () => {
			const text = await this.bridge.read(id);
			if (text == null) {
				return;
			}
			const [isLoadOk] = this.project.loadUnsaved(text, offer.path);
			if (isLoadOk) {
				// Its own copy first, so there's never a moment with none
				await this.tick();
				await this.discard(id);
				isRestored = true;
			}
		});
		return isRestored;
	}

	async discard(id: string): Promise<void> {
		await this.bridge.discard(id);
		this.$offers.set(this.$offers.value.filter((offer) => offer.id !== id));
	}

	private enqueue(work: () => Promise<void>): Promise<unknown> {
		this.queue = this.queue.then(work, work).catch(() => undefined);
		return this.queue;
	}
}
