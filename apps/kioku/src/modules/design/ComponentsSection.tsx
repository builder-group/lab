import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import React from 'react';
import { SegmentedControl, Spinner } from '@/components';
import { DESIGN_CATEGORIES, designCategory, type TDesignCategoryId } from './categories';
import { ThemeIslands, type TThemeShown } from './kit/Section';

/**
 * Settings › Components: the UI library in its states, one category at a time, each component with the rule each of
 * its examples follows, so the page is the library's rulebook as much as its gallery. Its examples show light, dark or
 * both side by side, whatever the app's theme is. Listed while Developer tools is on, see `developer-tools.ts`.
 */
export const ComponentsSection: React.FC<{ part: string | null }> = (props) => {
	const { part } = props;
	const category = designCategory(part);
	const shown = useFeatureState($themeShown);
	const Examples = EXAMPLES[category.id];
	return (
		<>
			<header className="flex items-start gap-6">
				<div className="flex min-w-0 flex-1 flex-col gap-1">
					<h2 className="text-base-content text-xl font-medium">{category.label}</h2>
					<p className="text-subtle text-sm">{category.description}</p>
				</div>
				<SegmentedControl<TThemeShown>
					value={shown}
					onValueChange={(value) => $themeShown.set(value)}
					options={THEMES}
				/>
			</header>
			<React.Suspense fallback={<Spinner className="mx-auto mt-16" />}>
				<ThemeIslands key={category.id} shown={shown}>
					<Examples />
				</ThemeIslands>
			</React.Suspense>
		</>
	);
};

// Kept while the window is open, so each category opens in the theme the last one showed
const $themeShown = createState<TThemeShown>('both');

const THEMES = [
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
	{ value: 'both', label: 'Both' }
] as const;

// Each category's examples, loaded when it first shows
const EXAMPLES = Object.fromEntries(
	DESIGN_CATEGORIES.map((category) => [
		category.id,
		React.lazy(() => category.load().then((content) => ({ default: content.Examples })))
	])
) as Record<TDesignCategoryId, React.LazyExoticComponent<React.FC>>;
