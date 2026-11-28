import { editor, expect, sidebar, test } from './test';

// A 1×1 PNG, for uploading an icon through the browser's file input
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64'
);

test.describe('shell', () => {
	test('should star a page into Favorites and kioku.yaml', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await page.getByRole('button', { name: 'Add to Favorites' }).click();

		const favorites = sidebar(page).getByRole('group', { name: 'Favorites' });
		await expect(favorites.getByRole('button', { name: 'Garden plan' })).toBeVisible();
		await expect.poll(() => workspace.read('kioku.yaml')).toBe('favorites:\n  - Garden plan.md\n');

		// From a favourite, like from its row under Pages
		await sidebar(page)
			.getByRole('group', { name: 'Pages' })
			.getByRole('button', { name: 'Welcome' })
			.click();
		await favorites.getByRole('button', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');

		await page.getByRole('button', { name: 'Remove from Favorites' }).click();
		await expect(favorites).toBeHidden();
		await expect.poll(() => workspace.read('kioku.yaml')).toBe('');
	});

	test('should open a parent from the breadcrumb', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await page.getByRole('table').getByRole('button', { name: 'Piranesi' }).first().click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');

		const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
		await expect(breadcrumb.getByRole('button', { name: 'Piranesi' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await breadcrumb.getByRole('button', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('table')).toBeVisible();
	});

	test('should name the agent whose kept suggestion made the last edit', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Add the peppers',
			files: [
				{
					path: 'Garden plan.md',
					text: 'Tomatoes along the fence.\n\nPeppers by the shed.\n',
					reason: 'Add the peppers you mentioned'
				}
			]
		});
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await expect(page.getByText('Edited just now by you')).toBeVisible();
		await sidebar(page).getByRole('button', { name: '1 to review' }).click();
		const set = sidebar(page).getByRole('region', { name: 'Suggested by Claude Code' });
		const row = set.getByRole('group', { name: 'Garden plan', exact: true });
		await row.hover();
		await row.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Peppers by the shed.');
		// Back on the page
		await page.keyboard.press('Meta+k');
		await page.getByRole('textbox', { name: 'Search pages or type a command' }).fill('Garden plan');
		await page.keyboard.press('Enter');

		await expect(page.getByText(/^Edited .+ by Claude Code$/)).toBeVisible({ timeout: 10_000 });
		// Edits are on disk, so nothing says unsaved; the line says what isn't in a version yet
		const notInVersion = page.getByRole('button', {
			name: /^Edited .+ by Claude Code, not in a version yet$/
		});
		await expect(notInVersion).toBeVisible();
		await expect(page.getByText('Unsaved', { exact: true })).toBeHidden();
		// The version names the agent in its trailer, and the top bar keeps naming it
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		await expect(notInVersion).toBeHidden({ timeout: 10_000 });
		await expect(page.getByRole('button', { name: /^Edited .+ by Claude Code$/ })).toBeVisible();
	});

	test('should bold the letters search matched', async ({ page, workspace }) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		// Recent pages lead before typing
		await expect(palette.getByRole('group', { name: 'Recent' })).toBeVisible();
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('plan');
		const result = palette.getByRole('button', { name: /^Garden plan/ });
		await expect(result.locator('mark')).toHaveText('plan');
	});

	test('should upload an image as a page icon', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await page.getByRole('textbox', { name: 'Page title' }).hover();
		await page.getByRole('button', { name: 'Add icon' }).click();
		await page.getByRole('button', { name: 'Change icon' }).click();
		await page.getByRole('tab', { name: 'Upload' }).click();
		await expect(page.getByRole('button', { name: 'Upload an image' })).toBeVisible();
		await page
			.getByLabel('Upload icon')
			.setInputFiles({ name: 'sprout.png', mimeType: 'image/png', buffer: PNG });

		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toContain('icon: Garden plan/sprout.png');
		expect(await workspace.exists('Garden plan/sprout.png')).toBe(true);
		// Shown as an image in the header and the sidebar
		await expect(page.getByRole('button', { name: 'Change icon' }).locator('img')).toBeVisible();
		await expect(
			sidebar(page).getByRole('button', { name: 'Garden plan' }).locator('img')
		).toBeVisible();
	});

	test('should show Today only once a daily journal is set up, offering it on ⌘J', async ({
		page,
		workspace
	}) => {
		// No fixed clock: the editor's change events are debounced by the time
		const now = new Date();
		const pad = (n: number): string => String(n).padStart(2, '0');
		const today = `Journal/${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.md`;
		await workspace.open(page);
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: 'Today' })).toBeHidden();
		await expect(
			sidebar(page).getByRole('button', { name: 'Weekly review', exact: true })
		).toBeHidden();

		await page.keyboard.press('Meta+j');
		const setup = page.getByRole('dialog', { name: 'Set up a daily journal' });
		await setup.getByRole('option', { name: 'New folder “Journal”' }).click();
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('journal:\n  daily: Journal\n');
		await expect(page.getByRole('heading', { level: 1 })).toContainText(String(now.getFullYear()));
		await expect(sidebar(page).getByRole('button', { name: 'Today' })).toBeVisible();

		// The day's page is written on its first edit, from the template, with the caret in its text
		expect(await workspace.exists(today)).toBe(false);
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Slept well');
		await expect.poll(() => workspace.read(today).catch(() => '')).toContain('Slept well');
		expect(await workspace.read(today)).toContain('What happened');
	});

	test('should show a Today row for a workspace with a daily journal', async ({ page, lifeos }) => {
		await lifeos.open(page);
		await expect(sidebar(page).getByRole('button', { name: 'Today' })).toBeVisible();
		await expect(
			sidebar(page).getByRole('button', { name: 'Weekly review', exact: true })
		).toBeHidden();
	});

	test('should list the pages of a plain folder', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Templates' }).click();
		await expect(page.getByRole('heading', { name: 'Templates' })).toBeVisible();
		await page.getByRole('list', { name: 'Pages in this folder' }).getByText('Daily').click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Daily');
	});
});
