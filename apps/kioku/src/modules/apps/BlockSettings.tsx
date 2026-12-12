import React from 'react';
import { createPortal } from 'react-dom';
import { FileCodeIcon, PopoverHeader, PopoverItem, PopoverSeparator } from '@/components';
import type { TBlockPanel } from '../editor';
import { SettingPicker, SettingsFields, type TSettingsFieldsProps } from './SettingsFields';

/**
 * An app block's Settings ›, the submenu of its block menu, as Turn into is one: a row per setting its manifest
 * declares, as View settings' rows, its name on the left and its value on the right, a picker's row with › opening
 * the picker in place under `← Name`, then Edit YAML for the rest of the block's data. The block menu shows the
 * submenu and hands its element over (`useBlockPanel`); the block draws into it, since it holds the values.
 */
export const BlockSettings: React.FC<TBlockSettingsProps> = (props) => {
	const { panel, fields, onEditYaml } = props;
	const [page, setPage] = React.useState<string | null>(null);
	const rootRef = React.useRef<HTMLDivElement>(null);
	const picked =
		page != null ? fields?.settings.find((setting) => setting.key === page) : undefined;
	React.useEffect(() => {
		if (panel.isByKeys) {
			focusables(rootRef.current)[0]?.focus();
		}
	}, [panel]);
	// The new page's first row takes the focus, so the keys go on from there
	React.useEffect(() => {
		const element = rootRef.current;
		if (element?.contains(document.activeElement) === true) {
			focusables(element)[0]?.focus();
		}
	}, [page]);
	const onKeyDown = (event: React.KeyboardEvent): void => {
		const element = rootRef.current;
		const target = event.target as HTMLElement;
		const isField = target instanceof HTMLInputElement && target.type !== 'checkbox';
		if (element == null) {
			return;
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			const rows = focusables(element);
			const at = rows.indexOf(target);
			const next = rows[(at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length];
			next?.focus();
			event.preventDefault();
		} else if (event.key === 'ArrowLeft' && !isField) {
			event.preventDefault();
			if (page != null) {
				setPage(null);
			} else {
				panel.close();
			}
		}
	};
	return createPortal(
		<div
			ref={rootRef}
			role="menu"
			aria-label={fields?.label ?? 'Settings'}
			data-app-settings=""
			className="flex flex-col"
			onKeyDown={onKeyDown}
		>
			{picked != null && fields != null ? (
				<>
					<PopoverHeader
						title={picked.label}
						onBack={() => setPage(null)}
						onClose={panel.close}
						className="-mx-(--menu-inset) -mt-(--menu-inset)"
					/>
					<SettingPicker
						setting={picked}
						value={fields.values[picked.key]}
						database={picked.type === 'property' ? fields.databaseOf(picked) : null}
						onChange={(value) => fields.onChange(picked.key, value)}
						onDone={() => setPage(null)}
					/>
				</>
			) : (
				<>
					{fields != null && fields.settings.length > 0 ? (
						<>
							<SettingsFields {...fields} look="menu" onOpenPicker={setPage} />
							<PopoverSeparator />
						</>
					) : null}
					<PopoverItem
						role="menuitem"
						data-edit-yaml=""
						onClick={() => {
							panel.closeMenu();
							onEditYaml();
						}}
					>
						<FileCodeIcon />
						Edit YAML
					</PopoverItem>
				</>
			)}
		</div>,
		panel.element
	);
};

interface TBlockSettingsProps {
	panel: TBlockPanel;
	/** The block's settings, while its app is there and reads */
	fields:
		(Omit<TSettingsFieldsProps, 'look' | 'onOpenPicker' | 'custom'> & { label: string }) | null;
	onEditYaml: () => void;
}

/** The rows the keys move between: buttons and fields that aren't disabled */
function focusables(element: HTMLElement | null): HTMLElement[] {
	return element == null
		? []
		: [
				...element.querySelectorAll<HTMLElement>(
					'button:not([disabled]):not([data-slot=help-tip]), input:not([disabled])'
				)
			];
}
