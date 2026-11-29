import { Table } from 'lucide-react';
import React from 'react';
import type { TMdBlock } from '../../markdown/ast';
import { markdownHost } from '../../markdown/host';
import { plainText } from '../../model/read';
import { defineBlock, type TBlockPartProps } from '../../spec/types';

/**
 * A table edited as its source: rendered from the engine's reading a moment after typing, with a line saying why,
 * and its source while the caret is in it
 */
const TableSource: React.FC<TBlockPartProps> = (props) => {
	const { source } = props;
	const [table, setTable] = React.useState<TTable | null>(null);

	React.useEffect(() => {
		let isCurrent = true;
		const timer = window.setTimeout(() => {
			void markdownHost.parse(source).then(
				(document) => {
					if (isCurrent) {
						setTable(tableOf(document.blocks[0]));
					}
				},
				() => {
					if (isCurrent) {
						setTable(null);
					}
				}
			);
		}, 150);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
		};
	}, [source]);

	if (table == null) {
		return <pre className="kioku-table-source">{source}</pre>;
	}
	const [header, ...rows] = table.rows;
	return (
		<div className="kioku-table">
			<table>
				{header != null ? (
					<thead>
						<tr>
							{header.map((cell, index) => (
								// Cells have no identity beyond their place
								// eslint-disable-next-line @eslint-react/no-array-index-key
								<th key={index} style={{ textAlign: table.align[index] }}>
									{cell}
								</th>
							))}
						</tr>
					</thead>
				) : null}
				<tbody>
					{rows.map((row, rowIndex) => (
						// eslint-disable-next-line @eslint-react/no-array-index-key
						<tr key={rowIndex}>
							{row.map((cell, index) => (
								// eslint-disable-next-line @eslint-react/no-array-index-key
								<td key={index} style={{ textAlign: table.align[index] }}>
									{cell}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
			<p className="kioku-table-note">
				Edited as Markdown: a row holds more cells than the header, which the table editor would
				drop.
			</p>
		</div>
	);
};

interface TTable {
	align: ('left' | 'center' | 'right' | undefined)[];
	rows: string[][];
}

function tableOf(block: TMdBlock | undefined): TTable | null {
	if (block?.type !== 'table') {
		return null;
	}
	return {
		align: block.align.map((a) =>
			a === 'left' || a === 'center' || a === 'right' ? a : undefined
		),
		rows: block.rows.map((row) => row.cells.map((cell) => plainText(cell.content)))
	};
}

/**
 * A GFM table, edited cell by cell: rich text in each cell, a header row first, an alignment per column. The cells,
 * keys and the row and column handles are the kernel's, see `ops/table.ts` and `view/table-view.ts`.
 *
 * A table whose rows hold more than their cells, such as cells beyond the header's, can't be written back from its
 * cells without losing them. It shows rendered and is edited as its source, `TableSource` above.
 */
export const table = defineBlock({
	id: 'table',
	label: 'Table',
	icon: Table,
	markdown: { native: 'table' },
	content: { table: { columns: 3, rows: 3 } },
	slash: [{ id: 'table', label: 'Table', hint: '|', keywords: ['grid', 'simple table'] }],
	view: { className: 'kioku-source', dataType: 'table', preview: TableSource }
});
