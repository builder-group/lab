import { createState } from 'feature-state';
import { commands } from '@/environment';
import type { TLine, TMdInline } from '../editor';

/**
 * The values of text properties as lines, with the date mentions and page links Rust reads in them. What a value
 * holds never changes, so each is read once, and those asked for in the same moment in one call.
 */
export class PropertyTexts {
	/** The lines read, by the value */
	readonly $lines = createState<Readonly<Record<string, TLine>>>({});

	private queue: string[] = [];
	private reading: Promise<void> | null = null;

	/** The value as a line, `null` while it has to be read, see `read` */
	line(value: string): TLine | null {
		return hasNoSyntax(value) ? { text: value } : (this.$lines.get()[value] ?? null);
	}

	/** Reads the value, unless its line is known */
	async read(value: string): Promise<void> {
		if (this.line(value) != null) {
			return;
		}
		if (!this.queue.includes(value)) {
			this.queue.push(value);
		}
		this.reading ??= Promise.resolve().then(() => this.readQueued());
		await this.reading;
	}

	/** The value that holds a line typed, its content as the editor gives it, read already, so it shows at once */
	async write(content: string): Promise<string> {
		const value = await commands.writePropertyText(content);
		await this.read(value);
		return value;
	}

	private async readQueued(): Promise<void> {
		const values = this.queue;
		this.queue = [];
		this.reading = null;
		const read = await commands.readPropertyTexts(values);
		this.$lines.set((lines) => ({
			...lines,
			...Object.fromEntries(
				values.map((value, i) => [value, { parts: JSON.parse(read[i] ?? '[]') as TMdInline[] }])
			)
		}));
	}
}

/** Whether a value or a typed text is only text: without `@` and `[[`, nothing in it reads as a mention or a link */
export function hasNoSyntax(text: string): boolean {
	return !text.includes('@') && !text.includes('[[');
}
