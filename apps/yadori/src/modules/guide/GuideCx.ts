import { createState } from 'feature-state';
import type { TWorkingView } from '@/modules/inspector/analysis-fields';
import type { ShellCx } from '@/modules/shell';

/** The result a Guide article was opened from, so it can show this project's numbers */
export interface TGuideContext {
	articleId: string;
	/** What the numbers are about, such as the connection's ends */
	about: string;
	working: TWorkingView;
}

/** Remembers what an article was opened from. Which article shows is the shell's right panel. */
export class GuideCx {
	readonly $context = createState<TGuideContext | null>(null);

	constructor(private readonly shell: ShellCx) {}

	open(articleId: string | null, context: Omit<TGuideContext, 'articleId'> | null = null): void {
		this.$context.set(articleId != null && context != null ? { articleId, ...context } : null);
		this.shell.openRight({ kind: 'guide', articleId });
	}

	/** Esc from the Guide's own search: the same as anywhere else in it */
	close(): void {
		this.shell.closeTopPanel();
		this.shell.focusWork();
	}
}
