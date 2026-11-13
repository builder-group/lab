import { readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

const PACKS_FOLDER = 'packs';

/**
 * Serves the bundled packs at `/packs` for the browser host, with `/packs/index.json` listing them, since a browser can't
 * list a folder. In a build the same files land in the output.
 */
export function packsPlugin(): Plugin {
	return {
		name: 'yadori-packs',
		configureServer(server) {
			server.middlewares.use('/packs', (request, response, next) => {
				const path = decodeURIComponent((request.url ?? '').split('?')[0] ?? '');
				if (path === '/index.json') {
					response.setHeader('Content-Type', 'application/json');
					response.end(JSON.stringify(packIndex()));
					return;
				}
				if (!isPackFile(path)) {
					next();
					return;
				}
				response.end(readFileSync(join(PACKS_FOLDER, path)));
			});
		},
		generateBundle() {
			this.emitFile({ type: 'asset', fileName: 'packs/index.json', source: JSON.stringify(packIndex()) });
			for (const file of allFiles()) {
				this.emitFile({ type: 'asset', fileName: `packs/${file}`, source: readFileSync(join(PACKS_FOLDER, file)) });
			}
		}
	};
}

/** A page asks for hundreds of these, so each looks at its own file and not the whole folder */
function isPackFile(path: string): boolean {
	const inFolder = relative(PACKS_FOLDER, join(PACKS_FOLDER, path));
	if (inFolder.startsWith('..') || isAbsolute(inFolder)) {
		return false;
	}
	return statSync(join(PACKS_FOLDER, inFolder), { throwIfNoEntry: false })?.isFile() ?? false;
}

function packIndex(): { packs: { folder: string; files: string[] }[] } {
	return {
		packs: readdirSync(PACKS_FOLDER)
			.filter((folder) => statSync(join(PACKS_FOLDER, folder)).isDirectory())
			.sort()
			.map((folder) => ({ folder, files: filesIn(join(PACKS_FOLDER, folder), join(PACKS_FOLDER, folder)) }))
	};
}

function allFiles(): string[] {
	return filesIn(PACKS_FOLDER, PACKS_FOLDER);
}

function filesIn(folder: string, root: string): string[] {
	return readdirSync(folder)
		.sort()
		.flatMap((name) => {
			const path = join(folder, name);
			return statSync(path).isDirectory() ? filesIn(path, root) : [relative(root, path).split(sep).join('/')];
		});
}
