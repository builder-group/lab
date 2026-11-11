import { Button, Field, inputClass } from '@/components/ui';
import type { DiagramEditor } from '@/modules/editor/useDiagramEditor';
import type { DiagramNode } from '@/modules/diagram';
import { assignNodes, boardStatus, makeBoardFromZone } from './actions';
import { boardUnits } from './units';

export const OPEN_BOARD_EVENT = 'wireframe:open-board-layout';

const STATUS_LABELS: Record<string, string> = {
	'to-place': 'Not placed yet',
	skipped: 'Not on a board',
	elsewhere: 'Off the board'
};

export function openBoardLayout(detail: { nodeId?: string; boardId?: string }): void {
	window.dispatchEvent(new CustomEvent(OPEN_BOARD_EVENT, { detail }));
}

/** Where a part goes in the real world, from its inspector. */
export function BoardNodeSection(props: { editor: DiagramEditor; node: DiagramNode; onNotice: (message: string) => void }) {
	const { editor, node, onNotice } = props;
	const { doc, apply } = editor;
	if (node.type === 'area') {
		return (
			<Button
				className="w-full"
				onClick={() => {
					const result = makeBoardFromZone(doc, node.id, boardUnits());
					if (!result) return;
					apply(() => result.doc);
					onNotice(result.message);
					openBoardLayout({ boardId: result.boardId });
				}}
			>
				Make a board from this zone
			</Button>
		);
	}
	const status = boardStatus(doc, node, boardUnits());
	if (!status) return null;
	const { sheet, boardId } = status;
	const assign = (target: string | null) => {
		const result = assignNodes(doc, [node.id], target, boardUnits());
		apply(() => result.doc);
		onNotice(result.message);
	};
	return (
		<Field label="Mounted on">
			<div className="flex items-center gap-1">
				<select
					aria-label="Board"
					className={inputClass}
					value={boardId ?? ''}
					onChange={(event) => {
						const { value } = event.target;
						if (value === 'none') assign(null);
						else if (value) assign(value);
					}}
				>
					{boardId ? null : <option value="">{STATUS_LABELS[status.status]}</option>}
					{sheet.boards.map((board) => (
						<option key={board.id} value={board.id}>
							{board.name}
						</option>
					))}
					<option value="new">New board</option>
					{status.status === 'skipped' ? null : <option value="none">Not on a board</option>}
				</select>
				<Button className="shrink-0 px-2" title={boardId ? 'Show on the board' : 'Open the board view'} onClick={() => openBoardLayout(boardId ? { nodeId: node.id, boardId } : { nodeId: node.id })}>
					Show
				</Button>
			</div>
		</Field>
	);
}
