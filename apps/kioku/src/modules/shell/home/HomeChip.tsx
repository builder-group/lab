import React from 'react';
import { HouseIcon, IconButton } from '@/components';
import { cn } from '@/lib';
import { SIDEBAR_WIDTH } from '../ShellCx';
import { Home, type THomeActions } from './Home';

/**
 * Home's chip at the start of the tab strip, Figma's house before its file tabs: the current card while Home shows,
 * as the current tab is, and a plain icon otherwise
 */
export const HomeChip: React.FC<{ isCurrent: boolean; onClick: () => void }> = (props) => {
	const { isCurrent, onClick } = props;
	return (
		<IconButton
			label="Home"
			aria-current={isCurrent ? 'page' : undefined}
			onClick={onClick}
			className={cn(
				'mr-1.5 shrink-0',
				isCurrent &&
					'text-base-content shadow-card border-(--card-edge) bg-(--overlay) hover:bg-(--overlay)'
			)}
		>
			<HouseIcon />
		</IconButton>
	);
};

/**
 * The window while no workspace is open: Home under a tab strip that holds Home's chip alone, where the open
 * workspace's tabs would follow it, so Home looks the same with a workspace open or not
 */
export const HomeWindow: React.FC<{ home: THomeActions }> = (props) => {
	const { home } = props;
	return (
		<div className="bg-base-300 flex h-full flex-col">
			<div data-tauri-drag-region className="flex h-10 w-full shrink-0 items-center">
				<div
					data-tauri-drag-region
					className="h-full shrink-0"
					style={{ width: SIDEBAR_WIDTH.initial }}
				/>
				<HomeChip isCurrent onClick={() => undefined} />
			</div>
			<main className="flex min-h-0 flex-1 px-2 pb-2">
				<Home home={home} here={null} />
			</main>
		</div>
	);
};
