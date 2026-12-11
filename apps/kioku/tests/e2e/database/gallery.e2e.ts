import fs from 'node:fs/promises';
import path from 'node:path';
import { box, expect, linkedView, openPage, settled, sidebar, test } from '../test';

// A 1×1 PNG
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64'
);

test.describe('gallery', () => {
	test('should preview a card’s first image or its start as the page draws it, and keep Card preview and Card size in the view', async ({
		page,
		playground
	}) => {
		const ada = await playground.read('people/ada-example.md');
		await playground.write(
			'people/ada-example.md',
			`${ada}\n![Portrait](Ada%20Example/portrait.png)\n`
		);
		await fs.mkdir(path.join(playground.root, 'People/Ada Example'), { recursive: true });
		await fs.writeFile(path.join(playground.root, 'People/Ada Example/portrait.png'), PNG);
		const bo = await playground.read('people/bo-sample.md');
		await playground.write(
			'people/bo-sample.md',
			`${bo}\n## Notes\n\nMet at the **conference**.\n`
		);
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'People', exact: true }).click();
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Gallery' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');

		// Page content by default, as in Notion: the first image, else the first lines
		const card = (name: string) => page.getByRole('link', { name, exact: true });
		await expect(card('Ada Example').locator('img')).toBeVisible();
		await expect(card('Bo Sample')).toContainText('Met at the conference.');
		// Drawn as the page draws it, its heading and bold included, not as plain lines
		await expect(
			card('Bo Sample').locator('[data-kind="heading"]', { hasText: 'Notes' })
		).toBeVisible();
		await expect(card('Bo Sample').locator('strong', { hasText: 'conference' })).toBeVisible();
		// And under it the title only, until the view picks properties, as Notion's cards
		await expect(card('Ada Example')).not.toContainText('Example Labs');

		// View settings › Layout holds them, as Notion's
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Layout/ }).click();
		await page.getByRole('combobox', { name: 'Card preview' }).click();
		await page.getByRole('option', { name: 'None' }).click();
		await expect(card('Ada Example').locator('img')).toHaveCount(0);
		// No card has the band then, as in Notion
		await expect(card('Bo Sample').locator(':scope > [aria-hidden]')).toHaveCount(0);
		await expect.poll(() => playground.read('people/database.yaml')).toContain('preview: none');

		await page.getByRole('combobox', { name: 'Card size' }).click();
		await page.getByRole('option', { name: 'Large' }).click();
		await expect.poll(() => playground.read('people/database.yaml')).toContain('card_size: large');
	});

	test('should keep the preview band on a card with nothing to preview, so a row’s titles line up, and end the gallery with a New page card', async ({
		page,
		workspace
	}) => {
		const schema = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			schema.replace('views:\n', 'views:\n  - name: Cards\n    type: gallery\n')
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const card = (name: string) => page.getByRole('link', { name, exact: true });
		await expect(card('Piranesi')).toBeVisible();
		await expect(card('The Dispossessed')).toContainText(
			'The ansible chapter is the one to reread.'
		);
		// Matches Notion: a row without a picture or text has the band empty, so its title is level with its neighbors'
		await settled(page);
		const titleTop = async (name: string): Promise<number> =>
			(await card(name).getByText(name, { exact: true }).boundingBox())?.y ?? -1;
		await expect(card('Piranesi').locator(':scope > [aria-hidden]')).toHaveCount(1);
		expect(await titleTop('Piranesi')).toBe(await titleTop('The Dispossessed'));
		expect(await titleTop('Four Thousand Weeks')).toBe(await titleTop('The Dispossessed'));

		// Matches Notion: New page is a card at the gallery's end, which opens the page
		await page
			.getByRole('list', { name: 'Pages' })
			.getByRole('button', { name: 'New page', exact: true })
			.click();
		await page.keyboard.type('Middlemarch');
		await page.keyboard.press('Enter');
		await expect(
			page
				.getByRole('complementary', { name: 'Side peek' })
				.getByRole('textbox', { name: 'Page title' })
		).toHaveText('Middlemarch');
		await expect.poll(() => workspace.exists('reading-list/middlemarch.md')).toBe(true);
		await expect(page.getByRole('link', { name: 'Middlemarch', exact: true })).toBeVisible();
	});

	test('should fit its cards to a column narrower than a card, as Notion’s do', async ({
		page,
		playground
	}) => {
		const gallery = linkedView('Gallery', 'recipes', 'type: gallery');
		await openPage(
			page,
			playground,
			'Narrow',
			`::::columns\n:::column\nOne\n:::\n\n:::column\n${gallery}:::\n\n:::column\nThree\n:::\n\n:::column\nFour\n:::\n::::\n`
		);
		const card = page.getByRole('link', { name: 'Pancakes', exact: true });
		await expect(card).toBeVisible();
		// Each card within the column holding the view, never running under the next one
		const next = page.getByText('Three', { exact: true });
		await expect
			.poll(async () => (await box(card)).x + (await box(card)).width <= (await box(next)).x)
			.toBe(true);
	});

	test('should cut off a checkbox’s name beside its box on a card too narrow for both', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('ingredients/database.yaml');
		await playground.write(
			'ingredients/database.yaml',
			schema.replaceAll('In pantry', 'In the pantry at home')
		);
		const gallery = linkedView(
			'Gallery',
			'ingredients',
			'type: gallery',
			'preview: none',
			'columns: [In the pantry at home]'
		).trimEnd();
		const columns = ['One', gallery, 'Three', 'Four'].map((text) => `:::column\n${text}\n:::\n`);
		await openPage(page, playground, 'Narrow', `::::columns\n${columns.join('\n')}::::\n`);
		const card = page.getByRole('link', { name: 'Beans', exact: true });
		const name = card.getByText('In the pantry at home', { exact: true });
		await expect(name).toBeVisible();
		const [checkbox, text] = [await box(card.getByRole('checkbox')), await box(name)];
		expect(text.x).toBeGreaterThanOrEqual(checkbox.x + checkbox.width);
		expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
	});

	test('should start a card’s preview with the page’s first heading, unless that heading is the title of a page without one', async ({
		page,
		workspace
	}) => {
		const schema = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			schema.replace('views:\n', 'views:\n  - name: Cards\n    type: gallery\n')
		);
		const piranesi = await workspace.read('reading-list/piranesi.md');
		await workspace.write(
			'reading-list/piranesi.md',
			`${piranesi}\n# The House\n\nThe statues in the halls.\n`
		);
		// Another tool's page without `title:`, whose leading heading is its title
		await workspace.write('reading-list/kindred.md', '# Kindred\n\nA novel about time.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const card = (name: string) => page.getByRole('link', { name, exact: true });

		// A page with `title:` shows its first heading as a block, as the page does
		await expect(
			card('Piranesi').locator('[data-kind="heading"]', { hasText: 'The House' })
		).toBeVisible();
		await expect(card('Piranesi')).toContainText('The statues in the halls.');
		// A page whose heading is its title shows it once, as the card's name
		await expect(card('Kindred')).toContainText('A novel about time.');
		await expect(card('Kindred').locator('[data-kind="heading"]')).toHaveCount(0);
	});

	test('should open a new card from New where the gallery opens its cards, the center peek as Notion’s gallery', async ({
		page,
		workspace
	}) => {
		const schema = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			schema.replace(
				'views:\n',
				'views:\n  - name: Cards\n    type: gallery\n    preview: none\n    open: center_peek\n'
			)
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByRole('link', { name: 'Piranesi', exact: true })).toBeVisible();

		// Matches Notion as inferred from its view settings: New opens the page as the view's Open pages in says
		await page.getByRole('button', { name: 'New page in Reading list' }).click();
		await page.keyboard.type('Kindred');
		const center = page.getByRole('dialog', { name: 'Center peek' });
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveText('Kindred');
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toHaveCount(0);
		// Card preview None: no card has the band, so a card is its title and properties, as Notion's
		await expect(
			page.getByRole('link', { name: 'Piranesi', exact: true }).locator(':scope > [aria-hidden]')
		).toHaveCount(0);
	});
});
