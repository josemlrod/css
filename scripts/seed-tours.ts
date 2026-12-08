import { spawnSync } from 'node:child_process';

import { tours } from './tour-catalog';

const result = spawnSync(
  'npx',
  [
    'convex',
    'run',
    'tours:seedTours',
    JSON.stringify({ tours }),
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
);

process.exit(result.status ?? 1);
