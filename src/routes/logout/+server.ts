import { redirect } from '@sveltejs/kit';
import { abmelden } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ cookies }) => {
	abmelden(cookies);
	redirect(303, '/login');
};
