// How far away is your database? Run:  npm run db:ping
// Every page load makes several database calls, so this number sets how fast CloudDock can feel.
import "dotenv/config";
import mariadb from "mariadb";

const url = new URL(process.env.DATABASE_URL ?? "");
const ssl = ["REQUIRED", "VERIFY_CA", "VERIFY_IDENTITY"].includes((url.searchParams.get("ssl-mode") ?? "").toUpperCase());
const started = performance.now();
const connection = await mariadb.createConnection({ host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: url.pathname.slice(1), connectTimeout: 15000, ...(ssl ? { ssl: true } : {}) });
const connectMs = Math.round(performance.now() - started);
const times = [];
for (let i = 0; i < 6; i++) { const t = performance.now(); await connection.query("SELECT 1"); times.push(performance.now() - t); }
await connection.end();
const typical = Math.round(times.slice(1).sort((a, b) => a - b)[2]);
console.log(`\n  Host: ${url.hostname}\n  New connection: ${connectMs} ms\n  One query (round trip): about ${typical} ms`);
console.log(typical < 40 ? "  Fast. The database is not what is slowing you down.\n"
  : typical < 120 ? "  OK. A page load makes a handful of these; expect a noticeable but fine delay.\n"
  : `  Slow. Each page load waits on several of these (${typical} ms each). Moving the database to a region near you, or running it locally, will help more than any code change.\n`);
