import { ArrowUpRight, Plus } from 'lucide-react';
import React from 'react';
import {
	pageTitle,
	parsePageFile,
	serializePageFile,
	useWorkspace,
	withProperty
} from '../workspace';
import type { TRow } from './database';
import { PropertyInput } from './PropertyList';
import { useDatabaseRows, useDatabaseSchema } from './use-database';

/** Table of a database folder: one row per page, one column per property */
export const DatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
	const schema = useDatabaseSchema(folder);
	const rows = useDatabaseRows(folder);
	const [newTitle, setNewTitle] = React.useState('');

	const setValue = async (row: TRow, name: string, value: unknown): Promise<void> => {
		const file = parsePageFile(await workspace.read(row.path));
		await workspace.write(row.path, serializePageFile(withProperty(file, name, value)));
		await workspace.versions.refresh();
	};

	const addRow = async (): Promise<void> => {
		const title = newTitle.trim();
		if (title === '') {
			return;
		}
		setNewTitle('');
		await workspace.createPage(folder, title);
	};

	if (schema == null || rows == null) {
		return null;
	}
	return (
		<div className="mx-auto w-full max-w-[1000px] px-14 pt-16 pb-24">
			<h1 className="text-fg text-[34px] leading-tight font-bold tracking-[-0.03em]">
				{pageTitle(folder)}
			</h1>
			<p className="text-fg-3 mt-1 text-sm">
				{rows.length} {rows.length === 1 ? 'page' : 'pages'} · each row is a page in this folder
			</p>
			<div className="mt-6 overflow-x-auto">
				<table className="w-full border-collapse text-sm">
					<thead>
						<tr className="border-border-1 text-fg-3 border-b text-left text-xs">
							<th className="h-8 min-w-56 px-2 font-normal">Name</th>
							{schema.properties.map((property) => (
								<th
									key={property.name}
									className="border-border-1 h-8 min-w-32 border-l px-2 font-normal"
								>
									{property.name}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.path} className="group border-border-1 hover:bg-hover/50 border-b">
								<td className="h-9 px-2">
									<button
										type="button"
										onClick={() => workspace.open(row.path)}
										className="text-fg flex items-center gap-1.5 font-medium hover:underline"
									>
										{row.title}
										<ArrowUpRight className="text-fg-3 size-3.5 opacity-0 group-hover:opacity-100" />
									</button>
								</td>
								{schema.properties.map((property) => (
									<td key={property.name} className="border-border-1 h-9 border-l p-0">
										<PropertyInput
											property={property}
											value={row.properties[property.name]}
											readOnly={false}
											onChange={(value) => void setValue(row, property.name, value)}
											className="focus:bg-hover h-9 w-full px-2"
										/>
									</td>
								))}
							</tr>
						))}
						<tr>
							<td colSpan={schema.properties.length + 1} className="h-9 px-2">
								<div className="text-fg-3 flex items-center gap-1.5">
									<Plus className="size-3.5" />
									<input
										value={newTitle}
										onChange={(e) => setNewTitle(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												void addRow();
											}
										}}
										placeholder="New page"
										className="text-fg placeholder:text-fg-3 flex-1 bg-transparent text-sm outline-none"
									/>
								</div>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</div>
	);
};

interface TDatabaseViewProps {
	folder: string;
}
