// S23: one-shot search for the Browser Companion bridge; prints {engine, items} JSON.
import { runSearch } from './web-search-core.mjs';

const query = String(process.argv[2] || '').trim();
const limit = Number(process.argv[3] || 5) || 5;
if (!query) {
  process.stdout.write(JSON.stringify({ engine: null, items: [], error: 'Missing query' }));
  process.exit(1);
}
try {
  const result = await runSearch(query, limit, process.env);
  process.stdout.write(JSON.stringify(result));
} catch (err) {
  process.stdout.write(JSON.stringify({ engine: null, items: [], error: err instanceof Error ? err.message : String(err) }));
  process.exitCode = 1;
}
