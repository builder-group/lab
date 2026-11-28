import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';
import type { THighlightRequest, THighlightResponse, TTokenSpan } from './highlight';
import capyDark from './themes/capy-dark.json';
import capyLight from './themes/capy-light.json';

/*
 * Shiki in a worker, so highlighting never holds up typing. Each token carries both themes' colours as CSS
 * variables (`defaultColor: false`), and the page's theme picks one, so a theme change never highlights again.
 * Grammars load the first time their language is asked for. The JavaScript regex engine skips Oniguruma's WASM.
 */

let highlighter: Promise<HighlighterCore> | null = null;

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
		themes: [capyLight as ThemeRegistration, capyDark as ThemeRegistration],
		langs: [],
		engine: createJavaScriptRegexEngine({ forgiving: true })
	});
	const shiki = await highlighter;
	if (!shiki.getLoadedLanguages().includes(language)) {
		await shiki.loadLanguage(grammar);
	}
	const { tokens } = shiki.codeToTokens(code, {
		lang: language,
		themes: { light: 'capy-light', dark: 'capy-dark' },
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

const PLAIN = `--shiki-light:${capyLight.colors['editor.foreground'].toUpperCase()};--shiki-dark:${capyDark.colors['editor.foreground'].toUpperCase()}`;
