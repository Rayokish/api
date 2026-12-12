'use strict';

const base = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3000';
const checks = [
  ['/health', (j) => j.success === true && j.result?.status === 'ONLINE'],
  ['/health/ready', (j) => j.success === true && j.result?.ready === true],
  ['/status', (j) => j.success === true && Array.isArray(j.result?.endpoints)],
  ['/api/catalog', (j) => j.success === true && j.result?.endpoints?.length > 0],
  ['/api/text/count?text=smoke%20test', (j) => j.success === true && j.result?.words === 2],
];
(async () => {
  let failures = 0;
  for (const [path, verify] of checks) {
    try {
      const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(10_000) });
      const body = await response.json();
      if (!response.ok || !verify(body)) throw new Error(`unexpected HTTP ${response.status} or response body`);
      console.log(`PASS ${path}`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${path}: ${error.message}`);
    }
  }
  if (failures) process.exit(1);
  console.log(`Verified ${checks.length} live local route responses; external media providers were not tested.`);
})();
