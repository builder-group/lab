import { DEFAULT_VIEW, type TDatabaseSchema, type TProperty, type TView } from './database';

/** A database as Rust sends it, for unit tests: what `read_database` reads, without reading a file */
export function testSchema(
	properties: TProperty[],
	views: TView[] = [DEFAULT_VIEW],
	rest: Partial<TDatabaseSchema> = {}
): TDatabaseSchema {
	return {
		folder: 'Test',
		title: 'Test',
		properties,
		reverse: [],
		page: properties.map(({ name }) => ({ name, visibility: 'show' })),
		views,
		repeats: [],
		version: 1,
		isReadOnly: false,
		diagnostics: [],
		...rest
	};
}
