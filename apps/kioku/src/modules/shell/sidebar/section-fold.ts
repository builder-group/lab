import { createState, type TState } from 'feature-state';
import { deviceRecord, isBoolean } from '@/environment';

/** Whether a section of the sidebar shows its rows, folded from its heading and kept per device */
export interface TSectionFold {
	$isOpen: TState<boolean>;
	set: (isOpen: boolean) => void;
}

/** A section's fold, kept under `name`, open until the person folds it */
export function sectionFold(name: string): TSectionFold {
	const record = deviceRecord({ name, version: 1, is: isBoolean, fallback: true });
	const $isOpen = createState(record.read());
	return {
		$isOpen,
		set: (isOpen) => {
			record.write(isOpen);
			$isOpen.set(isOpen);
		}
	};
}
