import { Button } from '@/components/ui';
import { detachNode, JOINT_WORDS, jointFamily, jointNeighbours } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { SectionLabel } from './shared';

/** What this part is bolted, mounted or plugged into, and a way to undo each. */
export function JointSection(props: NodeSectionProps) {
	const { editor, node, onNotice } = props;
	const neighbours = jointNeighbours(editor.doc, node.id);
	const words = JOINT_WORDS[jointFamily(node) ?? 'bus'];
	return (
		<div>
			<SectionLabel>{words.attached} to</SectionLabel>
			<ul className="space-y-1">
				{neighbours.map((other) => (
					<li key={other.id} className="flex items-center justify-between gap-2 text-sm">
						<span className="truncate">{other.label}</span>
						<Button
							className="h-7 shrink-0 px-2 text-xs"
							title={`${words.detach} this ${words.joint}`}
							onClick={() => {
								const result = detachNode(editor.getDoc(), node.id, other.id);
								if (result) {
									editor.apply(() => result.doc);
									onNotice(result.message);
								}
							}}
						>
							{words.detach}
						</Button>
					</li>
				))}
			</ul>
		</div>
	);
}
