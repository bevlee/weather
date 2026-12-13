import pg from 'pg';

export const pool = new pg.Pool({
	connectionString: process.env.DATABASE_URL,
	max: 5,
	connectionTimeoutMillis: 5000,
	idleTimeoutMillis: 30000
});

let initialised: Promise<void> | undefined;
export function checkStorage(): Promise<void> {
	initialised ??= pool.query(`
		CREATE TABLE IF NOT EXISTS push_subscriptions (
			endpoint text PRIMARY KEY,
			subscription jsonb NOT NULL,
			settings jsonb NOT NULL,
			tz text NOT NULL,
			last_sent text,
			created_at timestamptz NOT NULL DEFAULT now()
		)
	`).then(() => {}).catch((error: unknown) => {
		initialised = undefined;
		throw error;
	});
	return initialised.then(async () => { await pool.query('SELECT 1'); });
}
