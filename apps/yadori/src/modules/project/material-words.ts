import type { TCore } from '@/environment/core';
import { kindsAtEnds, materialCarries } from './material-carries';

/** What every pack calls the kinds of thing drawn with. The first to name one speaks for it. */
export function materialKindsOf(packs: TCore.Pack[]): Record<string, TCore.MaterialKind> {
	const kinds: Record<string, TCore.MaterialKind> = {};
	for (const pack of packs) {
		for (const [kind, words] of Object.entries(pack.materialKinds ?? {})) {
			kinds[kind] ??= words;
		}
	}
	return kinds;
}

/** A kind no pack names reads as its own name, so a new one still reads as something */
function wordsOfKind(kinds: Record<string, TCore.MaterialKind>, kind: string): TCore.MaterialKind {
	const name = kind.replaceAll('-', ' ');
	return kinds[kind] ?? { one: name, many: `${name}s`, article: null, conductorsFact: null };
}

function distinctWords(packs: TCore.Pack[], isWanted: (definition: TCore.PartDefinition) => boolean): TCore.MaterialKind[] {
	const kinds = materialKindsOf(packs);
	const words = new Map<string, TCore.MaterialKind>();
	for (const part of packs.flatMap((pack) => pack.parts)) {
		if (part.material != null && isWanted(part)) {
			const word = wordsOfKind(kinds, part.material.kind);
			if (!words.has(word.one)) {
				words.set(word.one, word);
			}
		}
	}
	return [...words.values()];
}

function listed(words: string[], last: string): string {
	return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1) ?? ''}`;
}

function capitalised(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface TMaterialWords {
	/** What the shelf of everything drawn with is called: `Cables and hoses` */
	shelf: string;
	/** What adding one says: `Add a cable or hose` */
	add: string;
	/** Any of them in a sentence: `cable or hose` */
	plain: string;
}

/** How the app speaks of what's drawn with, in the words of the packs loaded. With nothing to draw with, it's a roll. */
export function materialWords(packs: TCore.Pack[]): TMaterialWords {
	const words = distinctWords(packs, () => true);
	if (words.length === 0) {
		return { shelf: 'Rolls', add: 'Add a roll', plain: 'what you draw with' };
	}
	const plain = listed(words.map((word) => word.one), 'or');
	return { shelf: capitalised(listed(words.map((word) => word.many), 'and')), add: `Add ${words[0]?.article ?? 'a'} ${plain}`, plain };
}

/** What a joint is, in the words of what would otherwise join those ports: `Joined with no cable` */
export function jointLead(project: TCore.Project, packs: TCore.Pack[], joint: TCore.Joint): string {
	const kinds = kindsAtEnds(project, [joint]);
	const words = distinctWords(packs, (part) => materialCarries(part)?.some((kind) => kinds.includes(kind)) === true);
	return words.length > 0 ? `Joined with no ${listed(words.map((word) => word.one), 'or')}` : 'Joined directly';
}
