import { Schema, type Node } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { diffMarks, type TPageMark } from './page-marks';

// The editor's document shape: blocks by kind and attributes, each with a line of text
const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		block: { content: 'line group?', attrs: { kind: { default: 'text' }, data: { default: {} } } },
		line: { content: 'text*' },
		group: { content: 'block+' },
		text: {}
	}
});

function page(...blocks: Node[]): Node {
	return schema.node('doc', null, blocks);
}

function block(text: string, kind = 'text', data: Record<string, unknown> = {}): Node {
	return schema.node('block', { kind, data }, [
		schema.node('line', null, text !== '' ? [schema.text(text)] : [])
	]);
}

/** A bulleted item with items nested under it */
function item(text: string, ...nested: Node[]): Node {
	const line = schema.node('line', null, text !== '' ? [schema.text(text)] : []);
	const group = nested.length > 0 ? [schema.node('group', null, nested)] : [];
	return schema.node('block', { kind: 'bullet', data: {} }, [line, ...group]);
}

/** Each mark with the text it covers in `after`, or the text it says was removed */
function read(before: Node, after: Node): [TPageMark['kind'], string][] {
	return diffMarks(before, after).map((mark) => {
		switch (mark.kind) {
			case 'inserted':
			case 'insertedBlock':
				return [mark.kind, after.textBetween(mark.from, mark.to, '\n')];
			case 'removed':
				return [mark.kind, mark.text];
			case 'removedBlocks':
			case 'removedLines':
				return [mark.kind, mark.nodes.map((node) => node.textContent).join('\n')];
			case 'changed':
				return [mark.kind, ''];
		}
	});
}

describe('diffMarks function', () => {
	it('should mark new words and removed ones inside an edited block', () => {
		const marks = read(
			page(block('Tomatoes along the fence, in rows.')),
			page(block('Tomatoes by the fence, in rows.'))
		);

		expect(marks).toEqual([
			['removed', 'along'],
			['inserted', 'by']
		]);
	});

	it('should mark a removed block as removed blocks and leave the blocks that stay', () => {
		const marks = read(
			page(block('One.'), block('Two, gone.'), block('Three.')),
			page(block('One.'), block('Three.'))
		);

		expect(marks).toEqual([['removedBlocks', 'Two, gone.']]);
	});

	it('should label a block whose kind or attributes changed and mark only its changed words', () => {
		const level = read(
			page(block('Beds', 'heading', { level: 2 })),
			page(block('Beds', 'heading', { level: 3 }))
		);
		const color = read(
			page(block('Water early.')),
			page(block('Water early, twice a week.', 'text', { color: 'blue' }))
		);

		expect(level).toEqual([['changed', '']]);
		expect(color).toEqual([
			['changed', ''],
			['inserted', ', twice a week']
		]);
	});

	it('should keep a paragraph rewritten in place as one block, its old words struck', () => {
		const marks = read(
			page(block('Tomatoes along the fence.')),
			page(block('Peppers by the shed.'))
		);

		expect(marks.map(([kind]) => kind)).not.toContain('removedBlocks');
		expect(
			marks
				.filter(([kind]) => kind === 'removed')
				.map(([, text]) => text)
				.join(' ')
		).toContain('Tomatoes');
		expect(
			marks
				.filter(([kind]) => kind === 'inserted')
				.map(([, text]) => text)
				.join('')
		).toContain('Peppers');
	});

	it('should highlight a new block whole', () => {
		const marks = read(
			page(block('One.')),
			page(block('One.'), block('Basil beside the tomatoes.'))
		);

		expect(marks).toEqual([['inserted', 'Basil beside the tomatoes.']]);
	});

	it('should highlight a bullet typed where the page had an empty line as new, not as the line changed', () => {
		const marks = read(page(block('')), page(item('Net the berries in June')));

		expect(marks).toEqual([['inserted', 'Net the berries in June']]);
	});

	it('should show a block of another kind in a removed block’s place as removed and new, not as changed', () => {
		const marks = read(page(block('Water on Sundays.')), page(item('Net the berries in June')));

		expect(marks).toEqual([
			['removedBlocks', 'Water on Sundays.'],
			['inserted', 'Net the berries in June']
		]);
	});

	it('should strike a rewritten line’s old words as one run before its new ones, not interleaved', () => {
		const rewritten = read(
			page(block('Water on Sundays.')),
			page(block('Peas and beans by the gate.'))
		);
		const edited = read(page(block('Buy milk')), page(block('Buy eggs')));

		expect(rewritten).toEqual([
			['removed', 'Water on Sundays.'],
			['inserted', 'Peas and beans by the gate.']
		]);
		expect(edited).toEqual([
			['removed', 'milk'],
			['inserted', 'eggs']
		]);
	});

	it('should show a removed nested item as its own line, not joined onto its parent', () => {
		const before = page(item('Called the van dealer', item('nested point')), item('Next'));

		const kept = read(before, page(item('Called the van dealer'), item('Next')));
		const emptied = read(before, page(item(''), item('Next')));

		expect(kept).toEqual([['removedLines', 'nested point']]);
		expect(emptied).toEqual([
			['removed', 'Called the van dealer'],
			['removedLines', 'nested point']
		]);
	});
});
