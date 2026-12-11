import type { Transaction } from 'prosemirror-state';

/** What the transactions changed, as ranges of the last one's document */
export function changedRanges(transactions: readonly Transaction[]): [number, number][] {
	const ranges: [number, number][] = [];
	transactions.forEach((tr, index) => {
		const later = transactions.slice(index + 1);
		tr.mapping.maps.forEach((map, step) => {
			const rest = tr.mapping.slice(step + 1);
			map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
				let from = rest.map(newStart, -1);
				let to = rest.map(newEnd, 1);
				for (const next of later) {
					from = next.mapping.map(from, -1);
					to = next.mapping.map(to, 1);
				}
				ranges.push([from, to]);
			});
		});
	});
	return ranges;
}
