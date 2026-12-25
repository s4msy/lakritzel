import { alsUrl } from '#lib/pfade.ts';
import { antwort } from '#lib/server/api.ts';
import { freigaben } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) =>
	antwort(() => freigaben.folien(params.token, `/api/guest/${alsUrl(params.token)}/files/`, url.searchParams.get('hash')));
