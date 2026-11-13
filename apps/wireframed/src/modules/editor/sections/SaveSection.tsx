import React from 'react';
import { Button } from '@/components/ui';
import type { NodeSectionProps } from '../InspectorPanel';
import { SaveComponentDialog } from './SaveComponentDialog';

export function SaveSection(props: NodeSectionProps) {
	const { node, onSavedPart, onNotice } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<>
			<Button onClick={() => setIsOpen(true)}>Save to my components</Button>
			{isOpen ? <SaveComponentDialog node={node} onSaved={onSavedPart} onNotice={onNotice} onClose={() => setIsOpen(false)} /> : null}
		</>
	);
}
