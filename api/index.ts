import { createApiApp } from '../server/app.ts';

/**
 * Vercel Serverless Function entrypoint for all /api/* routes.
 * Reuses a single Express application instance across warm container invocations.
 */
const app = createApiApp();

export default app;
