const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const NEVER_TEST_PORTS = new Set([5432, 5434, 55471]);
const SAFE_DATABASE_NAME = /^[a-z][a-z0-9_]*_test$/i;

/** Rejects a database URL unless it is explicitly a local disposable test database. */
export function assertDisposableDatabase(connectionString: string): void {
  try {
    const url = new URL(connectionString);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
      throw new Error();
    }
    // libpq URI parameters can override host, port, and dbname. Do not accept any
    // query options in this harness, even when the visible authority looks local.
    if (url.search || url.hash) throw new Error();

    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!LOCAL_HOSTS.has(hostname)) throw new Error();

    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (!SAFE_DATABASE_NAME.test(databaseName)) throw new Error();

    const port = Number(url.port || '5432');
    if (!Number.isInteger(port) || port < 1 || port > 65535 || NEVER_TEST_PORTS.has(port)) {
      throw new Error();
    }

    const clusterPortValue = process.env.ACCOUNT88_TEST_CLUSTER_PORT;
    if (!clusterPortValue || !/^\d+$/.test(clusterPortValue)) throw new Error();
    const clusterPort = Number(clusterPortValue);
    if (!Number.isInteger(clusterPort) || clusterPort < 1 || clusterPort > 65535 ||
        NEVER_TEST_PORTS.has(clusterPort) || port !== clusterPort) {
      throw new Error();
    }
  } catch {
    // Keep connection strings, usernames, and credentials out of errors/logs.
    throw new Error('Account 88 tests require a local disposable PostgreSQL database ending in _test.');
  }
}
