import { lookup } from "node:dns/promises";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { Client, type Pool } from "pg";
import { pgConnectionOptions } from "./pgSsl";

function elapsedSince(start: number) {
  return Math.round(performance.now() - start);
}

/** How long a lookup takes, or null if it fails (e.g. no AAAA record). */
async function timeLookup(hostname: string, family?: 4 | 6) {
  const start = performance.now();
  try {
    await lookup(hostname, family ? { family } : {});
    return elapsedSince(start);
  } catch {
    return null;
  }
}

/**
 * Opens a throwaway connection and times its phases from pg's own events: the
 * TCP connect (which includes the OS-level name lookup), the TLS handshake and
 * the startup/auth exchange up to the server being ready for queries.
 */
async function timeConnectionPhases(connectionString: string) {
  const client = new Client(pgConnectionOptions(connectionString));
  const start = performance.now();
  let tcpAt: number | undefined;
  let tlsAt: number | undefined;
  client.connection.once("connect", () => {
    tcpAt = performance.now();
  });
  client.connection.once("sslconnect", () => {
    tlsAt = performance.now();
  });
  await client.connect();
  const readyAt = performance.now();
  await client.end();
  return {
    connectMs: tcpAt === undefined ? null : Math.round(tcpAt - start),
    tlsMs:
      tcpAt === undefined || tlsAt === undefined
        ? null
        : Math.round(tlsAt - tcpAt),
    authMs: tlsAt === undefined ? null : Math.round(readyAt - tlsAt),
  };
}

/**
 * Opens the pool's first connection and logs where the time went, as one
 * `Database cold connect` line in CloudWatch.
 *
 * The first connection in a cold Lambda takes over a second, far more than
 * DNS + TCP + TLS + auth should cost in-region, and Sentry only shows it as a
 * single `pg.connect` span. This runs the warm-up query alongside a separate
 * DNS lookup and a throwaway TCP connect to the same host, so the log splits
 * the total into the name lookup (`dnsMs`) and the connection phases below. `sinceProcessStartMs` shows how far into the
 * container's life the warm-up started.
 *
 * The first cold containers showed the DNS lookup alone taking 600-700 ms. To
 * tell an IPv6 (AAAA) wait from a slow first lookup, once the connection is up
 * it repeats the default lookup (`dnsRepeatMs`, shows whether the answer was
 * cached), then times IPv4-only (`dns4Ms`) and IPv6-only (`dns6Ms`, null if the
 * host has no AAAA record).
 *
 * The throwaway connection (`connectMs`, `tlsMs`, `authMs`) splits the rest
 * of the cost into phases. `eventLoopMaxMs` is the longest event-loop stall
 * while the warm-up ran, and `cpuMs` (user + system CPU since the process
 * started) against `uptimeMs` shows whether the container was CPU-starved.
 *
 * Diagnostic only: remove once we know which phase dominates.
 */
export async function warmUpWithTiming(pool: Pool, connectionString: string) {
  const { hostname } = new URL(connectionString);
  const eventLoop = monitorEventLoopDelay({ resolution: 10 });
  eventLoop.enable();
  const startedAt = performance.now();
  const sinceProcessStartMs = Math.round(process.uptime() * 1000);

  const dnsStart = performance.now();
  const dns = lookup(hostname)
    .then(() => ({ dnsMs: elapsedSince(dnsStart) }))
    .catch((error: unknown) => {
      console.warn("Database cold connect DNS probe failed", error);
      return { dnsMs: null };
    });
  const phases = timeConnectionPhases(connectionString).catch(
    (error: unknown) => {
      console.warn("Database cold connect probe failed", error);
      return { connectMs: null, tlsMs: null, authMs: null };
    },
  );

  await pool.query("select 1");
  const totalMs = elapsedSince(startedAt);

  const timings = { ...(await dns), ...(await phases) };
  eventLoop.disable();
  // Process CPU time against wall-clock time: well under 100% of the elapsed
  // time since the process started means it was waiting, not working.
  const cpu = process.cpuUsage();
  const cpuMs = Math.round((cpu.user + cpu.system) / 1000);
  const dnsRepeatMs = await timeLookup(hostname);
  const dns4Ms = await timeLookup(hostname, 4);
  const dns6Ms = await timeLookup(hostname, 6);

  console.log(
    "Database cold connect",
    JSON.stringify({
      totalMs,
      ...timings,
      dnsRepeatMs,
      dns4Ms,
      dns6Ms,
      sinceProcessStartMs,
      eventLoopMaxMs: Math.round(eventLoop.max / 1e6),
      cpuMs,
      uptimeMs: Math.round(process.uptime() * 1000),
    }),
  );
}
