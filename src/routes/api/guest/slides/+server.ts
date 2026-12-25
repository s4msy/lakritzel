import { antwort } from '#lib/server/api.ts';
import { freigaben } from '#lib/server/dienste.ts';
import { bilderErlauben, bildpfad, tokenAus } from '#lib/server/gastlink.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request, url, cookies }) =>
	antwort(async () => {
		const token = tokenAus(request);
		const id = freigaben.pruefe(token);
		bilderErlauben(cookies, url, id, token);
		return freigaben.folien(token, bildpfad(id), url.searchParams.get('hash'));
	});
