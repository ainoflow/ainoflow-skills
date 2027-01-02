// The gates of this repository, for the core pack's verify-runner.mjs: cheapest first, one table for people, agents
// and CI (npm run verify). `when` picks the gates a change needs; a gate that cannot run says why and is never
// counted as passed.
import { readdirSync } from 'node:fs';

// packs/ and intelligence/ are sources of the rendered agent files.
const rendered = (path) => /^(packs|intelligence)\//.test(path) || ['AGENTS.md', 'intelligence.yaml', 'intelligence.lock'].includes(path);
const operator = (path) => path.startsWith('operator/') || ['operator.yaml', 'intelligence.lock', 'intelligence/rules/dev-project-profile.md'].includes(path);

export default [
  {
    name: 'generated agent files',
    cost: 1,
    when: rendered,
    command: ['intelligence', 'sync', '--check'],
  },
  {
    // Every file Git tracks is checked (names, references, credentials, home paths), then every script test.
    name: 'repository checks and tests',
    cost: 1,
    when: () => true,
    command: ['npm', 'test'],
  },
  {
    // The Operator workflow's discovery, against the pack scripts intelligence.lock pins.
    name: 'operator discovery',
    cost: 2,
    when: operator,
    command: () => ['node', '--test', ...readdirSync('operator/test').filter((name) => name.endsWith('.test.mjs')).sort().map((name) => `operator/test/${name}`)],
  },
];
