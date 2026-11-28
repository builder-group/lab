import { registerCustomTheme, type DiffLineAnnotation } from '@pierre/diffs';
import { MultiFileDiff } from '@pierre/diffs/react';
import React from 'react';
import type { ThemeRegistration } from 'shiki';

/**
 * A file's change as a line diff, set up like Capy's `@pierre/diffs` surface: Kioku's code themes, words marked
 * inside changed lines, wrapped prose, and unchanged runs collapsed into "N unmodified lines" that expand.
 * `annotations` show something below a line, such as a change's Keep and Undo.
 */
export const SourceDiff = <GNote,>(props: TSourceDiffProps<GNote>): React.ReactElement => {
	const { path, before, after, diffStyle, annotations, renderAnnotation } = props;
	const isDark = useIsDark();
	const options = React.useMemo(
		() => ({
			theme: { light: 'capy-light', dark: 'capy-dark' },
			themeType: isDark ? ('dark' as const) : ('light' as const),
			diffStyle,
			lineDiffType: 'word-alt' as const,
			overflow: 'wrap' as const,
			expandUnchanged: false,
			disableFileHeader: true,
			unsafeCSS: UNSAFE_CSS
		}),
		[isDark, diffStyle]
	);
	return (
		<div className="diff-surface bg-card shadow-card overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-hairline)">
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
	annotations?: DiffLineAnnotation<GNote>[];
	renderAnnotation?: (annotation: DiffLineAnnotation<GNote>) => React.ReactNode;
}

// The code blocks' themes, so the line diff reads like a page's code
registerCustomTheme(
	'capy-light',
	async () =>
		(await import('../blocks/blocks/code/themes/capy-light.json')).default as ThemeRegistration
);
registerCustomTheme(
	'capy-dark',
	async () =>
		(await import('../blocks/blocks/code/themes/capy-dark.json')).default as ThemeRegistration
);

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

// Capy's rules inside the diff's shadow root: the card behind code and gutter, washes for changed lines, and
// "N unmodified lines" centred on a hairline with quiet expand buttons. The tokens come in through `.diff-surface`.
const UNSAFE_CSS = `
:host { --diffs-bg: var(--card); --diffs-selection-base: var(--primary); }
[data-background] [data-line][data-line-type="change-addition"],
[data-background] [data-no-newline][data-line-type="change-addition"],
[data-background] [data-column-number][data-line-type="change-addition"],
[data-background] [data-gutter-buffer][data-line-type="change-addition"] { --diffs-computed-diff-line-bg: var(--diff-add-wash); }
[data-background] [data-line][data-line-type="change-deletion"],
[data-background] [data-no-newline][data-line-type="change-deletion"],
[data-background] [data-column-number][data-line-type="change-deletion"],
[data-background] [data-gutter-buffer][data-line-type="change-deletion"] { --diffs-computed-diff-line-bg: var(--diff-del-wash); }
[data-background] [data-gutter-buffer], [data-background] [data-column-number] { --mix-light: 94%; --mix-dark: 90%; }
[data-separator="line-info"], [data-separator="line-info-basic"] { background-color: var(--diffs-bg); height: 24px; }
[data-separator-wrapper] { background-color: var(--diffs-bg); }
[data-expand-button], [data-separator-content] { background-color: transparent; }
[data-expand-button] { border-right: 0; min-width: 24px; margin: 2px 2px 2px 4px; border-radius: var(--radius-button, 6px); color: var(--muted-foreground-1); transition: color 100ms, background-color 100ms; }
[data-expand-button]:hover { color: var(--fg); background-color: var(--secondary); }
[data-separator-content] { color: var(--muted-foreground-2); justify-content: center; background: linear-gradient(var(--border-1), var(--border-1)) center / 100% 1px no-repeat; }
[data-expand-index] [data-separator-content]:hover { color: var(--fg); text-decoration: none; }
[data-unmodified-lines] { background-color: var(--diffs-bg); padding-inline: 8px; }
[data-overflow="wrap"] [data-code] { scrollbar-gutter: auto; }
[data-diff-type="split"][data-overflow="wrap"] { --diffs-code-grid: var(--diffs-grid-number-column-width) minmax(0, 1fr); }
`;
