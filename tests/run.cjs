// Runs every test file, or the names given, against a single shared browser.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

(async () => {
  const server = await chromium.launchServer({ executablePath: process.env.CHROME_PATH });
  const names = process.argv.slice(2);
  const files = fs
    .readdirSync(__dirname)
    .filter(f => f.endsWith('.test.cjs') && (!names.length || names.includes(f.split('.')[0])));
  const child = spawn(
    process.execPath,
    ['--test', '--test-reporter=spec', '--test-concurrency=3', ...files.map(f => path.join(__dirname, f))],
    { stdio: 'inherit', env: { ...process.env, BROWSER_WS: server.wsEndpoint() } },
  );
  child.on('exit', async code => {
    await server.close();
    process.exit(code ?? 1);
  });
})();
