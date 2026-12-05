// Prints the real reason a database connection fails. Run: node scripts/test-db.mjs
import "dotenv/config";
import mariadb from "mariadb";

try {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const sslMode = url.searchParams.get("ssl-mode")?.toUpperCase();
  console.log(`Connecting to ${url.hostname}:${url.port || 3306}, TLS ${sslMode && sslMode !== "DISABLED" ? "on" : "OFF"}`);
  const connection = await mariadb.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    connectTimeout: 10_000,
    ...(sslMode && sslMode !== "DISABLED" ? { ssl: true } : {}),
  });
  const tables = await connection.query("SHOW TABLES");
  console.log(`Connected. Tables found: ${tables.length}${tables.length ? "" : " (run the migration SQL first)"}`);
  await connection.end();
} catch (error) {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
}
