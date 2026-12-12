// Your open pull requests, from GitHub's search. The token is named, never held: Kioku puts the value in on the way
// to api.github.com, and this page never sees it.

const $ = (id) => document.getElementById(id);

function note(text) {
	$('note').hidden = text == null;
	$('note').textContent = text ?? '';
}

async function load() {
	const answer = await kioku.fetch('https://api.github.com/search/issues?q=is:pr+is:open+author:@me&sort=updated', {
		headers: {
			Accept: 'application/vnd.github+json',
			Authorization: 'Bearer {{secret.GITHUB_TOKEN}}'
		}
	});
	if (!answer.ok) {
		note(answer.message);
		return;
	}
	if (answer.value.status !== 200) {
		note(answer.value.status === 401 ? 'GitHub refused the token. Set a new one on the app’s page.' : `GitHub answered ${answer.value.status}.`);
		return;
	}
	const items = answer.value.json().items ?? [];
	note(items.length === 0 ? 'No open pull requests.' : null);
	$('pulls').replaceChildren(
		...items.map((pull) => {
			const item = document.createElement('li');
			item.className = 'pull';
			const title = document.createElement('span');
			title.className = 'pull-title';
			title.textContent = pull.title;
			const meta = document.createElement('span');
			meta.className = 'pull-meta';
			meta.textContent = `${pull.repository_url.split('/').slice(-2).join('/')}#${pull.number}`;
			item.append(title, meta);
			return item;
		})
	);
}

void kioku.ready().then(load);
