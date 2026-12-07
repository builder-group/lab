import React from 'react';
import {
	Button,
	ChevronDownIcon,
	Menu,
	MenuContent,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger
} from '@/components';

/**
 * What a version's changes are marked against: the version before it, the page as it is now, or nothing, which
 * shows the version as it was
 */
export type TCompareWith = 'previous' | 'now' | 'nothing';

/**
 * "Compared with: Previous version ▾", one control for what a version's marks mean, as Google Docs' Show changes and
 * Notion's restore view each answer half of: the version before it, by default, Now, which marks what Restore would
 * change, or Nothing, the version as it was without marks.
 */
export const CompareWith: React.FC<TCompareWithProps> = (props) => {
	const { value, onChange } = props;
	return (
		<Menu>
			<MenuTrigger
				render={
					<Button variant="ghost" size="regular" className="shrink-0 gap-1 font-normal">
						<span className="text-subtle">Compared with:</span>
						<span className="text-base-content font-medium">{OPTIONS[value].label}</span>
						<ChevronDownIcon className="text-faint" />
					</Button>
				}
			/>
			<MenuContent align="end" className="min-w-(--w-menu-lg)">
				<MenuRadioGroup value={value} onValueChange={(next) => onChange(next as TCompareWith)}>
					{ORDER.map((option) => (
						<MenuRadioItem key={option} value={option} closeOnClick>
							<span className="flex min-w-0 flex-1 items-baseline gap-3">
								<span className="shrink-0">{OPTIONS[option].label}</span>
								<span className="text-subtle ml-auto truncate text-xs">{OPTIONS[option].hint}</span>
							</span>
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuContent>
		</Menu>
	);
};

interface TCompareWithProps {
	value: TCompareWith;
	onChange: (value: TCompareWith) => void;
}

const ORDER: TCompareWith[] = ['previous', 'now', 'nothing'];

const OPTIONS: Record<TCompareWith, { label: string; hint: string }> = {
	previous: { label: 'Previous version', hint: 'What it changed' },
	now: { label: 'Now', hint: 'What Restore changes' },
	nothing: { label: 'Nothing', hint: 'As it was' }
};
