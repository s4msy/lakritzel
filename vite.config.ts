import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { existsSync } from 'node:fs';

// Vite würde `$…` im bcrypt-Hash als Variable deuten. Node liest .env wörtlich, so wie Compose.
if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			// Meldet +layout.svelte an, aber nur beim Besitzer. Gäste brauchen kein Programm auf Vorrat.
			serviceWorker: { register: false },
			csp: {
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// CodeMirror, KaTeX und Mermaid setzen Stile direkt am Element
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:', 'https:'],
					'font-src': ['self', 'data:'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			}
		})
	],
	// Ohne die Angabe löst Vite light-dark() schon an :root auf. Folien mit eigener Farbe brauchen es am Element.
	build: { cssTarget: ['chrome123', 'firefox120', 'safari17.5'], chunkSizeWarningLimit: 1500, license: { fileName: 'lizenzen.md' } }
});
