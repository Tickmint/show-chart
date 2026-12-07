import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const ensureScriptPath = path.join(
  root,
  'tests',
  'fixtures',
  'ensure-test-data.mjs',
);

const REQUIRED_FIXTURES = [
  'EUR_USD_test_data.json.gz',
  'GBP_USD_test_data.json.gz',
  'USD_JPY_test_data.json.gz',
  'XAU_USD_test_data.json.gz',
];

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'show-chart-testdata-'));
  tempDirs.push(dir);
  return dir;
}

function runBootstrapper(args: string[]) {
  return spawnSync(process.execPath, [ensureScriptPath, ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Test Data Bootstrapper & CI Fixture Wiring', () => {
  it('generates all 4 compressed .json.gz fixtures in an empty directory with no raw .json files', () => {
    const fixturesDir = path.join(root, 'tests', 'fixtures');
    expect(fs.existsSync(path.join(fixturesDir, 'generate_test_data.ts'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(fixturesDir, 'generate_test_data.py'))).toBe(
      false,
    );

    const tmpDir = createTempDir();

    const result = runBootstrapper(['--dir', tmpDir]);
    expect(result.status).toBe(0);

    const files = fs.readdirSync(tmpDir);
    const rawJson = files.filter(
      (f) => f.endsWith('.json') && !f.endsWith('.json.gz'),
    );
    expect(rawJson).toEqual([]);

    for (const fixture of REQUIRED_FIXTURES) {
      const fullPath = path.join(tmpDir, fixture);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(0);
    }
  });

  it('is idempotent and skips regeneration when all 4 fixtures already exist', () => {
    const tmpDir = createTempDir();

    const firstRun = runBootstrapper(['--dir', tmpDir]);
    expect(firstRun.status).toBe(0);

    const initialMtimes = REQUIRED_FIXTURES.map(
      (name) => fs.statSync(path.join(tmpDir, name)).mtimeMs,
    );

    const secondRun = runBootstrapper(['--dir', tmpDir]);
    expect(secondRun.status).toBe(0);

    const afterMtimes = REQUIRED_FIXTURES.map(
      (name) => fs.statSync(path.join(tmpDir, name)).mtimeMs,
    );
    expect(afterMtimes).toEqual(initialMtimes);
  });

  it('cleans up stray raw .json files and regenerates when a fixture is missing', () => {
    const tmpDir = createTempDir();

    const firstRun = runBootstrapper(['--dir', tmpDir]);
    expect(firstRun.status).toBe(0);

    const strayJsonPath = path.join(tmpDir, 'EUR_USD_test_data.json');
    fs.writeFileSync(strayJsonPath, '{}', 'utf8');
    fs.unlinkSync(path.join(tmpDir, 'XAU_USD_test_data.json.gz'));

    const repairRun = runBootstrapper(['--dir', tmpDir]);
    expect(repairRun.status).toBe(0);

    expect(fs.existsSync(strayJsonPath)).toBe(false);
    for (const fixture of REQUIRED_FIXTURES) {
      const fullPath = path.join(tmpDir, fixture);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(0);
    }
  });

  it('fails with non-zero exit code and clear stderr when generator script is missing', () => {
    const tmpDir = createTempDir();
    const missingGenerator = path.join(tmpDir, 'does_not_exist.ts');

    const result = runBootstrapper([
      '--dir',
      tmpDir,
      '--generator',
      missingGenerator,
    ]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Generator script not found');
  });

  it('wires prepare:test-data into package.json and GitHub Actions workflows', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ) as { scripts?: Record<string, string> };

    expect(pkg.scripts?.['prepare:test-data']).toBe(
      'node tests/fixtures/ensure-test-data.mjs',
    );
    expect(pkg.scripts?.test).toBe('pnpm run prepare:test-data && vitest run');
    expect(pkg.scripts?.verify).toContain('pnpm run test');

    const prCheckWorkflow = fs.readFileSync(
      path.join(root, '.github', 'workflows', 'pr-check.yml'),
      'utf8',
    );
    expect(prCheckWorkflow).toContain('pnpm run prepare:test-data');
    expect(prCheckWorkflow).toContain('pnpm run verify');

    const deployWorkflow = fs.readFileSync(
      path.join(root, '.github', 'workflows', 'deploy.yml'),
      'utf8',
    );
    expect(deployWorkflow).toContain('pnpm run prepare:test-data');
    expect(deployWorkflow).toContain('pnpm run verify');
  });
});
