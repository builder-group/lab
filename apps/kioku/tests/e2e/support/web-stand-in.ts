import http from 'node:http';

/*
 * The web as the apps' tests see it: Kioku sends every request an app makes here, `<host><path>`, see
 * `KIOKU_APPS_WEB_URL` in playwright.config.ts. It answers the feeds of the Feeds example and GitHub's search for the
 * GitHub example, and keeps whether the search arrived with the tests' made-up token, which `/seen` says without
 * repeating it. Everything else is a 404, so no test reaches the real web.
 */

/** The token tests/e2e/apps/secrets.e2e.ts gives the GitHub example; made up, it opens nothing anywhere */
const TEST_TOKEN = 'kioku-e2e-made-up-token';

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
	<title>Rust Blog</title>
	<entry>
		<title>Announcing Rust 9.0</title>
		<link rel="alternate" href="https://blog.rust-lang.org/2026/11/01/Rust-9.0.html" />
		<published>2026-11-01T00:00:00Z</published>
	</entry>
	<entry>
		<title>A year of the compiler team</title>
		<link rel="alternate" href="https://blog.rust-lang.org/2026/10/20/compiler-year.html" />
		<published>2026-10-20T00:00:00Z</published>
	</entry>
</feed>`;

const RSS = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
	<channel>
		<title>Hacker News: Front Page</title>
		<item>
			<title>Show HN: A garden planner in plain text</title>
			<link>https://example.com/garden-planner</link>
			<pubDate>Tue, 03 Nov 2026 09:00:00 GMT</pubDate>
		</item>
	</channel>
</rss>`;

const PULLS = {
	total_count: 1,
	items: [
		{
			title: 'Add a dark theme to the settings page',
			number: 42,
			repository_url: 'https://api.github.com/repos/example/notes'
		}
	]
};

let github: 'none' | 'authorized' | 'refused' = 'none';

const port = Number(process.argv[2]);
http
	.createServer((request, response) => {
		const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
		const send = (status: number, type: string, body: string): void => {
			response.writeHead(status, { 'Content-Type': type });
			response.end(body);
		};
		switch (url.pathname) {
			case '/health':
				return send(200, 'text/plain', 'ok');
			case '/seen':
				return send(200, 'application/json', JSON.stringify({ github }));
			case '/blog.rust-lang.org/feed.xml':
				return send(200, 'application/atom+xml', ATOM);
			case '/hnrss.org/frontpage':
				return send(200, 'application/rss+xml', RSS);
			case '/api.github.com/search/issues': {
				const isAuthorized = request.headers.authorization === `Bearer ${TEST_TOKEN}`;
				github = isAuthorized ? 'authorized' : 'refused';
				return isAuthorized
					? send(200, 'application/json', JSON.stringify(PULLS))
					: send(401, 'application/json', '{"message":"Bad credentials"}');
			}
			default:
				return send(404, 'text/plain', 'Not here');
		}
	})
	.listen(port, '127.0.0.1');
