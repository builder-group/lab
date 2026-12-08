import { registerCustomTheme, type DiffLineAnnotation } from '@pierre/diffs';
import { MultiFileDiff } from '@pierre/diffs/react';
import React from 'react';
import type { ThemeRegistration } from 'shiki';
import { cn } from '@/lib';
import { loadCodeTheme } from '../../editor';
import { CONTEXT_LINES } from './diff-rows';

/**
 * A file's change as a line diff, on a `@pierre/diffs` surface: words marked inside changed lines,
 * wrapped prose, and unchanged runs collapsed into "N unchanged lines" that expand, counted like the rendered
 * review's. Text keeps one color with headings bold, so only the washes of changed lines carry meaning, and the
 * gutter shows the old and the new line number. `annotations` show something below a line, such as a change's
 * Keep and Discard.
 */
export const SourceDiff = <GNote,>(props: TSourceDiffProps<GNote>): React.ReactElement => {
	const {
		path,
		before,
		after,
		diffStyle,
		isFullWidth = false,
		annotations,
		renderAnnotation
	} = props;
	const isDark = useIsDark();
	const options = React.useMemo(
		() => ({
			theme: { light: 'kioku-diff-light', dark: 'kioku-diff-dark' },
			themeType: isDark ? ('dark' as const) : ('light' as const),
			diffStyle,
			lineDiffType: 'word-alt' as const,
			overflow: 'wrap' as const,
			expandUnchanged: false,
			disableFileHeader: true,
			parseDiffOptions: { context: CONTEXT_LINES },
			unsafeCSS: UNSAFE_CSS,
			onPostRender: (node: HTMLElement) => {
				const root = node.shadowRoot ?? node;
				renameSeparators(root);
				if (diffStyle === 'unified') {
					numberOldLines(root);
				}
			}
		}),
		[isDark, diffStyle]
	);
	return (
		<div
			className={cn(
				'diff-surface bg-base-100 overflow-hidden',
				isFullWidth
					? 'border-separator border-y-[0.5px]'
					: 'shadow-card rounded-(--radius-card) border-[0.5px] border-(--card-edge)'
			)}
		>
			<MultiFileDiff<GNote, undefined>
				oldFile={{ name: path, contents: before ?? '' }}
				newFile={{ name: path, contents: after ?? '' }}
				options={options}
				// The library parses the files itself and needs no worker for pages this size
				disableWorkerPool
				{...(annotations != null && renderAnnotation != null
					? { lineAnnotations: annotations, renderAnnotation }
					: {})}
			/>
		</div>
	);
};

interface TSourceDiffProps<GNote> {
	path: string;
	before: string | null;
	after: string | null;
	diffStyle: 'unified' | 'split';
	/** Across the content area's whole width, as a code editor's diff, its gutter at the left edge, rather than a card */
	isFullWidth?: boolean;
	annotations?: DiffLineAnnotation<GNote>[];
	renderAnnotation?: (annotation: DiffLineAnnotation<GNote>) => React.ReactNode;
}

// The code blocks' themes in one color, with headings bold
registerCustomTheme('kioku-diff-light', async () =>
	plainTheme('kioku-diff-light', await loadCodeTheme('light'))
);
registerCustomTheme('kioku-diff-dark', async () =>
	plainTheme('kioku-diff-dark', await loadCodeTheme('dark'))
);

function plainTheme(name: string, theme: ThemeRegistration): ThemeRegistration {
	return {
		...theme,
		name,
		tokenColors: [
			{ scope: ['markup.heading', 'entity.name.section'], settings: { fontStyle: 'bold' } }
		]
	};
}

/** The library says "N unmodified lines"; Kioku says "unchanged", as the rendered review does */
function renameSeparators(root: ParentNode): void {
	for (const label of root.querySelectorAll<HTMLElement>('[data-unmodified-lines]')) {
		const text = label.textContent;
		if (text.includes('unmodified')) {
			label.textContent = text.replace('unmodified', 'unchanged');
		}
	}
}

/**
 * Gives each row of the one-column gutter its old line number, for the stylesheet to show before the new one. A
 * context line's old number is its new one, plus the lines removed and minus the lines added above it.
 */
function numberOldLines(root: ParentNode): void {
	let offset = 0;
	for (const item of root.querySelectorAll<HTMLElement>('[data-gutter] [data-column-number]')) {
		const number = Number(item.dataset['columnNumber']);
		const type = item.dataset['lineType'];
		if (type === 'change-deletion') {
			item.dataset['oldNumber'] = String(number);
			offset++;
		} else if (type === 'change-addition') {
			item.dataset['oldNumber'] = '';
			offset--;
		} else if (Number.isFinite(number)) {
			item.dataset['oldNumber'] = String(number + offset);
		}
	}
}

/** Whether the app shows its dark theme, see `ThemeProvider` */
function useIsDark(): boolean {
	const [isDark, setIsDark] = React.useState(() =>
		document.documentElement.classList.contains('dark')
	);
	React.useEffect(() => {
		const root = document.documentElement;
		const observer = new MutationObserver(() => setIsDark(root.classList.contains('dark')));
		observer.observe(root, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, []);
	return isDark;
}

// Rules inside the diff's shadow root: the card behind code and gutter, washes on changed lines only, and
// "N unchanged lines" centered on a hairline. A fold is one target the width of the row: the label's ::after covers
// the row, so a click anywhere on it is a click on the label, which the library expands, and the chevron only shows
// it. The library draws its separators' wrappers, in the gutter and the second column of a split diff included, on
// `--diffs-bg-separator`, a gray of its own that showed as a stray gray block; they take the card's color. The
// tokens come in through `.diff-surface`.
// The unified gutter shows a row's old number from `numberOldLines` before its new one, after the bars, which use
// ::before; a removed line shows only its old number.
const UNSAFE_CSS = `
:host { --diffs-bg: var(--base-100); --diffs-bg-separator: var(--base-100); --diffs-selection-base: var(--primary); }
[data-line], [data-line] span { color: var(--base-content) !important; }
[data-diff-type="single"] { --diffs-min-number-column-width: 7ch; }
[data-diff-type="single"] [data-column-number] { display: flex; justify-content: flex-end; gap: 1ch; }
[data-diff-type="single"] [data-column-number]::after { content: attr(data-old-number); order: -1; min-width: 3ch; text-align: right; }
[data-diff-type="single"] [data-column-number] [data-line-number-content] { min-width: 3ch; }
[data-diff-type="single"] [data-column-number][data-line-type="change-deletion"] [data-line-number-content] { visibility: hidden; }
[data-background] [data-line][data-line-type="change-addition"],
[data-background] [data-no-newline][data-line-type="change-addition"],
[data-background] [data-column-number][data-line-type="change-addition"],
[data-background] [data-gutter-buffer][data-line-type="change-addition"] { --diffs-computed-diff-line-bg: light-dark(color-mix(in oklab, var(--success) 6%, var(--base-100)), color-mix(in oklab, var(--success) 10%, var(--base-100))); }
[data-background] [data-line][data-line-type="change-deletion"],
[data-background] [data-no-newline][data-line-type="change-deletion"],
[data-background] [data-column-number][data-line-type="change-deletion"],
[data-background] [data-gutter-buffer][data-line-type="change-deletion"] { --diffs-computed-diff-line-bg: light-dark(color-mix(in oklab, var(--error) 6%, var(--base-100)), color-mix(in oklab, var(--error) 10%, var(--base-100))); }
[data-background] [data-gutter-buffer], [data-background] [data-column-number] { --mix-light: 94%; --mix-dark: 90%; }
[data-separator="line-info"], [data-separator="line-info-basic"] { background-color: var(--diffs-bg); height: 24px; }
[data-separator-wrapper] { background-color: var(--diffs-bg); }
[data-expand-button], [data-separator-content] { background-color: transparent; }
[data-expand-button] { border-right: 0; min-width: 24px; margin: 2px 2px 2px 4px; color: var(--faint); pointer-events: none; transition: color 100ms; }
[data-separator-content] { color: var(--subtle); justify-content: center; background: linear-gradient(color-mix(in oklab, var(--base-content) 8%, transparent), color-mix(in oklab, var(--base-content) 8%, transparent)) center / 100% 1px no-repeat; }
[data-expand-index] [data-separator-content]:hover { text-decoration: none; }
[data-unmodified-lines] { background-color: var(--diffs-bg); padding-inline: 8px; transition: color 100ms, background-color 100ms; }
[data-expand-index] [data-separator-wrapper] { border-radius: var(--radius-button, 6px); transition: background-color 100ms; }
[data-expand-index] [data-unmodified-lines]::after { content: ""; position: absolute; inset: 0; }
[data-expand-index] [data-separator-wrapper]:hover { background-color: color-mix(in oklab, var(--base-content) 5%, transparent); }
[data-expand-index] [data-separator-wrapper]:hover [data-unmodified-lines] { background-color: color-mix(in oklab, var(--base-content) 5%, transparent); color: var(--base-content); }
[data-expand-index] [data-separator-wrapper]:hover [data-expand-button] { color: var(--base-content); }
[data-overflow="wrap"] [data-code] { scrollbar-gutter: auto; }
[data-diff-type="split"][data-overflow="wrap"] { --diffs-code-grid: var(--diffs-grid-number-column-width) minmax(0, 1fr); }
`;
