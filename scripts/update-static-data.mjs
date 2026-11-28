import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCountiesResults, getAllCounties } from '../src/cec-scraper.mjs';
import { REGION_ORDER } from '../src/counties.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../public/data');

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  const allCounties = getAllCounties();
  await fs.writeFile(
    path.join(DATA_DIR, 'counties.json'),
    JSON.stringify({ counties: allCounties, regions: REGION_ORDER }, null, 2) + '\n',
    'utf8'
  );

  const codes = allCounties.map((c) => c.code);
  const results = await fetchCountiesResults(codes, { force: true, includeOutline: true });
  const successCount = results.filter((r) => !r.error).length;

  const payload = {
    fetchedAt: new Date().toISOString(),
    count: results.length,
    counties: results
  };

  await fs.writeFile(
    path.join(DATA_DIR, 'latest.json'),
    JSON.stringify(payload, null, 2) + '\n',
    'utf8'
  );

  console.log(`Updated static data: ${successCount}/${results.length} counties succeeded.`);
  if (successCount === 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Failed to update static data:', err);
  process.exitCode = 1;
});
