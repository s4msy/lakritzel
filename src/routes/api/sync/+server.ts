import { json } from '@sveltejs/kit';
import { ablage } from '#lib/server/dienste.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async () => json(await ablage.abgleichen());
