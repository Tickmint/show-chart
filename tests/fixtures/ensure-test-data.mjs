import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REQUIRED_FIXTURES = [
  'EUR_USD_test_data.json.gz',
  'GBP_USD_test_data.json.gz',
  'USD_JPY_test_data.json.gz',
  'XAU_USD_test_data.json.gz',
];

function parseCliArgs(argv, scriptDir) {
  let targetDir = scriptDir;
  let generatorPath = path.join(scriptDir, 'generate_test_data.py');
  let force = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--dir' && i + 1 < argv.length) {
      targetDir = path.resolve(argv[++i]);
    } else if (arg.startsWith('--dir=')) {
      targetDir = path.resolve(arg.slice('--dir='.length));
    } else if (arg === '--generator' && i + 1 < argv.length) {
      generatorPath = path.resolve(argv[++i]);
    } else if (arg.startsWith('--generator=')) {
      generatorPath = path.resolve(arg.slice('--generator='.length));
    }
  }

  return { targetDir, generatorPath, force };
}

function inspectTargetDir(targetDir) {
  if (!fs.existsSync(targetDir)) {
    return {
      missingOrEmpty: [...REQUIRED_FIXTURES],
      rawJsonFiles: [],
    };
  }

  const missingOrEmpty = [];
  for (const filename of REQUIRED_FIXTURES) {
    const filePath = path.join(targetDir, filename);
    if (!fs.existsSync(filePath)) {
      missingOrEmpty.push(filename);
      continue;
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) {
      missingOrEmpty.push(filename);
    }
  }

  const entries = fs.readdirSync(targetDir);
  const rawJsonFiles = entries.filter(
    (name) => name.endsWith('.json') && !name.endsWith('.json.gz'),
  );

  return { missingOrEmpty, rawJsonFiles };
}

function getPythonCandidates(generatorPath, targetDir) {
  const scriptArgs = [generatorPath, '--output-dir', targetDir];
  if (process.platform === 'win32') {
    return [
      { command: 'python', args: scriptArgs },
      { command: 'py', args: ['-3', ...scriptArgs] },
      { command: 'python3', args: scriptArgs },
    ];
  }
  return [
    { command: 'python3', args: scriptArgs },
    { command: 'python', args: scriptArgs },
  ];
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const { targetDir, generatorPath, force } = parseCliArgs(
    process.argv.slice(2),
    scriptDir,
  );

  const initialState = inspectTargetDir(targetDir);
  const needsGeneration =
    force ||
    initialState.missingOrEmpty.length > 0 ||
    initialState.rawJsonFiles.length > 0;

  if (!needsGeneration) {
    process.exit(0);
  }

  if (!fs.existsSync(generatorPath)) {
    console.error(
      `[ensure-test-data] Generator script not found: ${generatorPath}`,
    );
    process.exit(1);
  }

  fs.mkdirSync(targetDir, { recursive: true });

  const candidates = getPythonCandidates(generatorPath, targetDir);
  const failures = [];
  let succeeded = false;

  for (const candidate of candidates) {
    const result = spawnSync(candidate.command, candidate.args, {
      cwd: targetDir,
      encoding: 'utf8',
      stdio: 'pipe',
    });

    if (!result.error && result.status === 0) {
      succeeded = true;
      break;
    }

    const detail = result.error
      ? result.error.message
      : (result.stderr || result.stdout || `exit code ${result.status}`).trim();
    failures.push(`${candidate.command}: ${detail}`);
  }

  if (!succeeded) {
    console.error('[ensure-test-data] Failed to run test data generator:');
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exit(1);
  }

  const finalState = inspectTargetDir(targetDir);
  if (
    finalState.missingOrEmpty.length > 0 ||
    finalState.rawJsonFiles.length > 0
  ) {
    console.error(
      '[ensure-test-data] Post-generation fixture verification failed.',
    );
    if (finalState.missingOrEmpty.length > 0) {
      console.error(
        `  Missing or empty: ${finalState.missingOrEmpty.join(', ')}`,
      );
    }
    if (finalState.rawJsonFiles.length > 0) {
      console.error(
        `  Unexpected raw JSON files: ${finalState.rawJsonFiles.join(', ')}`,
      );
    }
    process.exit(1);
  }

  console.log(
    `[ensure-test-data] Verified ${REQUIRED_FIXTURES.length} test fixtures in ${targetDir}`,
  );
}

main();
