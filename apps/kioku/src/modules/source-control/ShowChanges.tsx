import React from 'react';
import {
	Button,
	ChevronDownIcon,
	Menu,
	MenuContent,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	Switch
} from '@/components';

/** What a version's changes are marked against: the version before it, or the page as it is now */
export type TCompareWith = 'previous' | 'now';

/**
 * Google Docs' Show changes for a version: on, its changes are marked; off, the page shows as it was, as Notion's
 * version history shows it. While on, "Compared with" says against what, the version before by default, or now,
 * which marks what Restore would change.
 */
export const ShowChanges: React.FC<TShowChangesProps> = (props) => {
	const { isOn, onChange, compareWith, onCompareWith } = props;
	const id = React.useId();
	return (
		<div className="flex shrink-0 items-center gap-1">
			<label
				htmlFor={id}
				className="text-muted-foreground-1 hover:text-foreground flex h-7 cursor-default items-center gap-1.5 rounded px-1.5 text-xs font-medium select-none"
			>
				<Switch id={id} aria-label="Show changes" checked={isOn} onCheckedChange={onChange} />
				Show changes
			</label>
			{isOn && onCompareWith != null ? (
				<Menu>
					<MenuTrigger
						render={
							<Button variant="ghost" size="sm" className="gap-1 font-normal">
								<span className="text-muted-foreground-2">Compared with</span>
								<span className="text-foreground font-medium">{COMPARE[compareWith]}</span>
								<ChevronDownIcon className="text-icon-muted" />
							</Button>
						}
					/>
					<MenuContent align="end" className="min-w-(--w-menu-sm)">
						<MenuRadioGroup
							value={compareWith}
							onValueChange={(value) => onCompareWith(value as TCompareWith)}
						>
							<MenuRadioItem value="previous" closeOnClick>
								{COMPARE.previous}
							</MenuRadioItem>
							<MenuRadioItem value="now" closeOnClick>
								{COMPARE.now}
							</MenuRadioItem>
						</MenuRadioGroup>
					</MenuContent>
				</Menu>
			) : null}
		</div>
	);
};

interface TShowChangesProps {
	isOn: boolean;
	onChange: (isOn: boolean) => void;
	compareWith: TCompareWith;
	/** Without it there is no choice, such as in a page's history in place */
	onCompareWith?: (compareWith: TCompareWith) => void;
}

const COMPARE: Record<TCompareWith, string> = {
	previous: 'Previous version',
	now: 'Now'
};
