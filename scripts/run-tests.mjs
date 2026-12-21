import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const TESTS_DIR = path.join(ROOT_DIR, 'tests');
const OUT_DIR = path.join(ROOT_DIR, 'node_modules', '.tmp', 'tests');

async function discoverTestFiles(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.ts'))
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

async function main() {
  const testFiles = await discoverTestFiles(TESTS_DIR);
  if (testFiles.length === 0) {
    console.error(`Error: No *.test.ts files found in ${TESTS_DIR}`);
    process.exitCode = 1;
    return;
  }

  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });

  const bundledFiles = [];
  for (const testFile of testFiles) {
    const baseName = path.basename(testFile, '.test.ts');
    const outFile = path.join(OUT_DIR, `${baseName}.test.mjs`);

    await esbuild.build({
      entryPoints: [testFile],
      outfile: outFile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
      sourcemap: 'inline',
      logLevel: 'silent',
    });

    bundledFiles.push(outFile);
  }

  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--test', ...bundledFiles], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (signal) {
        resolve(1);
      } else {
        resolve(code ?? 1);
      }
    });
  });

  process.exitCode = exitCode;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
