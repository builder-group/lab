import type { TCommandCall } from './commands';

/** What Undo and Redo call an edit, as a Mac app names them. An edit with no word here is just Undo. */
const LABELS: Record<string, string> = {
	'part.add': 'Add Part',
	'part.remove': 'Remove Part',
	'part.edit': 'Edit Part',
	'part.setFact': 'Change Fact',
	'part.startFrom': 'Say What It Connects With',
	'part.setPurchaseStatus': 'Change Status',
	'part.setExtraQuantity': 'Change Quantity',
	'placement.add': 'Place Part',
	'placement.update': 'Move',
	'placement.remove': 'Delete',
	'placement.rotate': 'Rotate',
	'placement.reorder': 'Arrange',
	'frame.add': 'Add Frame',
	'frame.update': 'Change Frame',
	'frame.remove': 'Delete Frame',
	'group.add': 'Group',
	'group.remove': 'Ungroup',
	'group.rename': 'Rename Group',
	'note.add': 'Add Note',
	'note.update': 'Edit Note',
	'note.remove': 'Delete Note',
	'run.add': 'Connect',
	'run.remove': 'Delete Connection',
	'run.setMaterial': 'Choose Material',
	'run.insertPart': 'Insert Part',
	'placement.setPart': 'Change Part',
	'run.setRoute': 'Move Connection',
	'run.confirmLength': 'Confirm Length',
	'run.unconfirmLength': 'Use Drawn Length',
	'run.setConditions': 'Change Conditions',
	'run.setExtraMetres': 'Change Spare Length',
	'joint.add': 'Join',
	'joint.remove': 'Delete Joint',
	'canvas.add': 'Add Canvas',
	'canvas.rename': 'Rename Canvas',
	'finding.dismiss': 'Dismiss Check',
	'finding.restore': 'Restore Check',
	'scenario.setOn': 'Change Scenario',
	'scenario.setOpen': 'Change Scenario'
};

/** The last named command speaks for the edit, as placing from the Catalog first adds and then places */
export function editLabel(commands: readonly TCommandCall[]): string | null {
	for (const command of [...commands].reverse()) {
		const label = LABELS[command.name];
		if (label != null) {
			return label;
		}
	}
	return null;
}
