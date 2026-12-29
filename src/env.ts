import { defineEnvVars } from '@sveltejs/kit/env';

const text = (fallback: string) => ({ schema: (v: string | undefined) => v?.trim() || fallback });

export const variables = defineEnvVars({
	ADMIN_PASSWORD_HASH: {
		description: 'bcrypt-Hash des Anmeldepassworts',
		schema: (v) => {
			if (!v || !/^\$2[aby]\$\d\d\$.{53}$/.test(v)) {
				throw new Error('ADMIN_PASSWORD_HASH muss ein bcrypt-Hash sein (siehe README)');
			}
			return v;
		}
	},
	SESSION_SECRET: {
		description: 'Schlüssel für die Sitzungs-Cookies, z. B. aus `openssl rand -hex 32`',
		schema: (v) => {
			if (!v || v.length < 32) throw new Error('SESSION_SECRET braucht mindestens 32 Zeichen');
			return v;
		}
	},
	DATA_DIR: { description: 'Ablage für Notizen und Exporte', ...text('./data') },
	SATZ_SOCKET: { description: 'Socket des Satzdienstes (LaTeX)', ...text('./data/satz/satz.sock') },
	TEMPLATE_DIR: { description: 'Mitgelieferte LaTeX-Vorlagen', ...text('./vorlagen') },
	FONT_DIR: { description: 'Mitgelieferte Schriften für das PDF', ...text('./schriften') },
	GIT_REMOTE_URL: {
		description: 'HTTPS-Adresse des Notiz-Repos. Leer: nur lokale Commits.',
		schema: (v) => {
			const url = v?.trim() ?? '';
			if (/^https?:\/\/[^/]*@/.test(url)) {
				throw new Error('Zugangsdaten gehören in GIT_USERNAME und GIT_TOKEN, nicht in GIT_REMOTE_URL');
			}
			return url;
		}
	},
	GIT_BRANCH: text('main'),
	GIT_USERNAME: text(''),
	GIT_TOKEN: text(''),
	GIT_AUTHOR_NAME: text('Lakritzel'),
	GIT_AUTHOR_EMAIL: text('lakritzel@localhost'),
	SYNC_MINUTES: {
		description: 'Abstand des automatischen Abgleichs in Minuten',
		schema: (v) => {
			const n = Number(v?.trim() || 5);
			if (!(n >= 1 && n <= 1440)) throw new Error('SYNC_MINUTES muss zwischen 1 und 1440 liegen');
			return n;
		}
	}
});
