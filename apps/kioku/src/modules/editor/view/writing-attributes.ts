/**
 * What the page's editors, its text and its title, ask of the system's text input: no autocorrect and no automatic
 * capitals, which macOS applies as words are typed and Notion's desktop app doesn't, while spelling is still
 * underlined, as Notion's web app does
 */
export const WRITING_ATTRIBUTES = {
	autocorrect: 'off',
	autocapitalize: 'off',
	spellcheck: 'true'
} as const satisfies Record<string, string>;
