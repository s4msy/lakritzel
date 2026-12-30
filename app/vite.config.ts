import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const hier = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Diese beiden Dateien des gemeinsamen Codes gibt es für die App in eigener Fassung. */
const EIGENE = ['api.ts', 'umgebung.ts'];

/** Tauscht sie überall aus, außer wenn die App selbst auf das Original zugreift. */
function tauschen(): Plugin {
	const paare = new Map(EIGENE.map((d) => [hier(`../src/lib/${d}`), hier(`./src/lib/${d}`)]));
	return {
		name: 'lakritzel-app',
		enforce: 'pre',
		async resolveId(quelle, von, o) {
			if (!EIGENE.some((d) => quelle.endsWith(`/${d}`)) || von?.startsWith(hier('./src/lib/'))) return;
			const ziel = await this.resolve(quelle, von, { ...o, skipSelf: true });
			return (ziel && paare.get(ziel.id)) ?? ziel;
		}
	};
}

export default defineConfig({
	plugins: [
		tauschen(),
		sveltekit({
			adapter: adapter({ fallback: 'index.html' }),
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:', 'https:'],
					'font-src': ['self', 'data:'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self']
				}
			}
		})
	],
	resolve: { alias: [{ find: /^#lib\//, replacement: hier('../src/lib/') }] },
	server: { fs: { allow: [hier('..')] } },
	build: { cssTarget: ['chrome123'], chunkSizeWarningLimit: 1500, license: { fileName: 'lizenzen.md' } }
});
