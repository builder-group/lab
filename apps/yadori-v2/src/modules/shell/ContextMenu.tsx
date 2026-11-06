import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { useShellCx } from './ShellProvider';
import type { TContextItem, TContextMenu } from './ShellCx';

const WIDTH = 228;
const ROW = 26;

/** A native feeling menu at the pointer: arrows and Enter, Esc or a press elsewhere closes it, and it keeps inside the window */
export const ContextMenu: React.FC = () => {
	const shell = useShellCx();
	const menu = useFeatureState(shell.$contextMenu);

	return menu != null ? (
		<MenuBody
			key={`${String(menu.x)},${String(menu.y)}`}
			menu={menu}
		/>
	) : null;
};

const MenuBody: React.FC<{ menu: TContextMenu }> = (props) => {
	const { menu } = props;
	const shell = useShellCx();
	const ref = React.useRef<HTMLDivElement>(null);
	const [active, setActive] = React.useState(-1);

	React.useEffect(() => {
		ref.current?.focus({ preventScroll: true });
		const close = (event: PointerEvent): void => {
			if (ref.current?.contains(event.target as Node) !== true) {
				shell.closeContextMenu();
			}
		};
		window.addEventListener('pointerdown', close, true);
		return () => {
			window.removeEventListener('pointerdown', close, true);
		};
	}, [shell]);

	const { items } = menu;
	const height = items.reduce((sum, item) => sum + (item === 'separator' ? 9 : ROW), 8);
	const x = Math.min(menu.x, window.innerWidth - WIDTH - 8);
	const y = Math.min(menu.y, window.innerHeight - height - 8);
	const enabled = items.flatMap((item, index) => (item !== 'separator' && item.isDisabled !== true ? [index] : []));

	const pick = (item: Exclude<TContextItem, 'separator'>): void => {
		shell.closeContextMenu();
		item.onPick();
	};

	return (
		<div
			aria-label="Menu"
			className="bg-control border-line-strong shadow-popover text-ui text-ink fixed z-50 rounded-lg border p-1 outline-none!"
			data-testid="context-menu"
			onContextMenu={(event) => {
				event.preventDefault();
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Escape') {
					shell.closeContextMenu();
				} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
					event.preventDefault();
					const at = enabled.indexOf(active);
					const next = event.key === 'ArrowDown' ? enabled[at + 1] ?? enabled[0] : enabled[at - 1] ?? enabled.at(-1);
					setActive(next ?? -1);
				} else if (event.key === 'Enter') {
					const item = items[active];
					if (item != null && item !== 'separator') {
						event.preventDefault();
						pick(item);
					}
				}
			}}
			ref={ref}
			role="menu"
			style={{ left: x, top: y, width: WIDTH }}
			tabIndex={-1}
		>
			{items.map((item, index) =>
				item === 'separator' ? (
					<div className="bg-line mx-1.5 my-1 h-px" key={`after-${String((items[index - 1] as { label?: string } | undefined)?.label)}`} role="separator" />
				) : (
					<button
						className={cn('flex h-[26px] w-full items-center justify-between gap-3 rounded-sm px-2 text-left', item.isDisabled === true ? 'text-ink-3' : index === active ? 'bg-accent-tint' : 'hover:bg-hover')}
						disabled={item.isDisabled}
						key={item.label}
						onClick={() => {
							pick(item);
						}}
						onPointerEnter={() => {
							setActive(index);
						}}
						role="menuitem"
						type="button"
					>
						<span className="truncate">{item.label}</span>
						{item.keys != null ? <kbd className="mono-tabular text-micro text-ink-2 shrink-0">{item.keys}</kbd> : null}
					</button>
				)
			)}
		</div>
	);
};
