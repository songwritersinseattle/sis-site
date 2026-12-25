// Protects the database from bursts of requests: sst.config.ts gives this to sstAppInfra as the web app's concurrency.
// (Scanner paths such as /.env are answered 404 at CloudFront by sstAppInfra itself.)

/**
 * The most web server Lambdas that may run at once, per stage. Each holds up to 3 database connections (app/lib/db),
 * and production, staging and Listmonk share one RDS instance with roughly 200. A scanner's burst once used all of them.
 */
export const webConcurrencyLimits: Record<string, number | undefined> = {
  production: 30,
  staging: 10,
};
