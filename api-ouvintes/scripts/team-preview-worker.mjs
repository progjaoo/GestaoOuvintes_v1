// Finite invocation for a protected Vercel Schedule or an explicit operator run.
const job = process.argv[2];
const jobs = { email: { path: '/api/cron/listener-email', method: 'POST' }, retention: { path: '/api/cron/music-request-retention', method: 'GET' } };
if (!Object.hasOwn(jobs, job ?? '')) throw new Error('Choose email or retention.');
const base = new URL(process.env.TEAM_PREVIEW_API_URL ?? '');
if (base.origin !== 'https://radio88-equipe-api.vercel.app' || base.pathname !== '/' || base.search || base.hash || base.username || base.password || !process.env.CRON_SECRET) throw new Error('Only the dedicated Preview API and an explicit secret are allowed.');
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers['x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const response = await fetch(new URL(jobs[job].path, base), { method: jobs[job].method, headers, redirect: 'error', signal: AbortSignal.timeout(25_000) });
if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error(`Preview job failed (${response.status}); no automatic retry.`);
const result = await response.json();
console.log(JSON.stringify({ job, processed: result.processed, deletedCount: result.deletedCount, retentionDays: result.retentionDays, status: result.status }));
