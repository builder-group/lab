import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';
import darkTheme from './code-themes/dark.json';
import lightTheme from './code-themes/light.json';
import type { THighlightRequest, THighlightResponse, TTokenSpan } from './highlight';

/*
 * Shiki in a worker, so highlighting never holds up typing. Each token carries both themes' colours as CSS
 * variables (`defaultColor: false`), and the page's theme picks one, so a theme change never highlights again.
 * Grammars load the first time their language is asked for. The JavaScript regex engine skips Oniguruma's WASM.
 */

let highlighter: Promise<HighlighterCore> | null = null;
const loaded = new Map<string, Promise<void>>();

self.onmessage = async (event: MessageEvent<THighlightRequest>) => {
	const { id, code, language } = event.data;
	let spans: TTokenSpan[] = [];
	try {
		spans = await highlight(code, language);
	} catch (error) {
		console.warn(`Couldn't highlight ${language}`, error);
	}
	self.postMessage({ id, spans } satisfies THighlightResponse);
};

async function highlight(code: string, language: string): Promise<TTokenSpan[]> {
	const grammar = bundledLanguages[language as keyof typeof bundledLanguages];
	if (grammar == null) {
		return [];
	}
	highlighter ??= createHighlighterCore({
		themes: [lightTheme as ThemeRegistration, darkTheme as ThemeRegistration],
		langs: [],
		engine: createJavaScriptRegexEngine({ forgiving: true })
	});
	const shiki = await highlighter;
	// Once per language, also when blocks ask for it together
	let loading = loaded.get(language);
	if (loading == null) {
		loading = shiki.loadLanguage(grammar).then(() => {
			// In WebKit the first text tokenized with a new grammar can miss rules, such as a TypeScript arrow
			// function's parameters, while later passes are right. With both themes the light one goes first, so
			// light mode showed the first block on a page plain. A throwaway pass takes that first turn.
			shiki.codeToTokens(' ', { lang: language, theme: 'light' });
		});
		loaded.set(language, loading);
	}
	await loading;
	const { tokens } = shiki.codeToTokens(code, {
		lang: language,
		themes: { light: 'light', dark: 'dark' },
		defaultColor: false
	});
	const spans: TTokenSpan[] = [];
	for (const token of tokens.flat()) {
		const style = Object.entries(token.htmlStyle ?? {})
			.map(([name, value]) => `${name}:${value}`)
			.join(';');
		// Plain text in both themes inherits the page's text colour
		if (style === PLAIN || token.content.trim() === '') {
			continue;
		}
		spans.push([token.offset, token.offset + token.content.length, style]);
	}
	return spans;
}

const PLAIN = `--shiki-light:${lightTheme.colors['editor.foreground'].toUpperCase()};--shiki-dark:${darkTheme.colors['editor.foreground'].toUpperCase()}`;
