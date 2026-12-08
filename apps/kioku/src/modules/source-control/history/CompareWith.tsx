import React from 'react';
import {
	Menu,
	MenuContent,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	ToolbarMenuButton
} from '@/components';

/**
 * What a version's changes are marked against: the version before it, the page as it is now, or nothing, which
 * shows the version as it was
 */
export type TCompareWith = 'previous' | 'now' | 'nothing';

/**
 * "Compared with: Previous version ⌄", one control for what a version's marks mean, as Google Docs' Show changes and
 * Notion's restore view each answer half of: the version before it, by default, Now, which marks what Restore would
 * change, or Nothing, the version as it was without marks. It is a bar's ⌄ choice, `ToolbarMenuButton`, at the size
 * of the bar it sits in, a review's header or the floating bar, and its menu checks the choice at the row's end, as
 * every menu of the library does, each choice's line after its name.
 */
export const CompareWith: React.FC<TCompareWithProps> = (props) => {
	const { value, size = 'large', onChange } = props;
	return (
		<Menu>
			<MenuTrigger
				render={
					<ToolbarMenuButton size={size} className="shrink-0">
						<span className="text-subtle">Compared with:</span>
						<span className="ml-1">{OPTIONS[value].label}</span>
					</ToolbarMenuButton>
				}
			/>
			<MenuContent align="end" className="min-w-(--w-menu-lg)">
				<MenuRadioGroup value={value} onValueChange={(next) => onChange(next as TCompareWith)}>
					{ORDER.map((option) => (
						<MenuRadioItem key={option} value={option} closeOnClick>
							<span className="shrink-0">{OPTIONS[option].label}</span>
							<span className="text-subtle ml-1 min-w-0 truncate">{OPTIONS[option].hint}</span>
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuContent>
		</Menu>
	);
};

interface TCompareWithProps {
	value: TCompareWith;
	/** The bar's: `large` in a review's header, `regular` in the floating bar */
	size?: 'regular' | 'large';
	onChange: (value: TCompareWith) => void;
}

const ORDER: TCompareWith[] = ['previous', 'now', 'nothing'];

const OPTIONS: Record<TCompareWith, { label: string; hint: string }> = {
	previous: { label: 'Previous version', hint: 'What it changed' },
	now: { label: 'Now', hint: 'What Restore changes' },
	nothing: { label: 'Nothing', hint: 'As it was' }
};
