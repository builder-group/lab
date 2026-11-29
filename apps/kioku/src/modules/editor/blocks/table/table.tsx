import { Table } from 'lucide-react';
import React from 'react';
import type { TMdBlock, TMdInline } from '../../markdown/ast';
import { markdownHost } from '../../markdown/host';
import { plainText } from '../../model/read';
import { defineBlock, type TBlockPartProps } from '../../spec/types';

/**
 * The table as the engine reads its source, cells as plain text. It follows the source a moment after typing.
 *
 * Note: render-only until tables get cell editing; a click shows the source to edit
 */
const TablePreview: React.FC<TBlockPartProps> = (props) => {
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
	const rows = block.rows as { cells: { content: TMdInline[] }[] }[];
	return {
		align: block.align.map((a) => (a === 'left' || a === 'center' || a === 'right' ? a : undefined)),
		rows: rows.map((row) => row.cells.map((cell) => plainText(cell.content)))
	};
}

/** A GFM table, shown as a table and edited as its source until it has cell editing of its own */
export const table = defineBlock({
	id: 'table',
	label: 'Table',
	icon: Table,
	markdown: { native: 'table' },
	content: { code: true, initial: '|  |  |\n| --- | --- |\n|  |  |' },
	slash: [{ id: 'table', label: 'Table', hint: '|', keywords: ['grid', 'simple table'] }],
	view: { className: 'kioku-source', dataType: 'table', preview: TablePreview }
});
