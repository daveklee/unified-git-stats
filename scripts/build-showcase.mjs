#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PACKAGE_ROOT } from '../src/lib/refresh.mjs';
import { generateDemoStats, generateTripleAccountDemoStats } from '../src/lib/demo-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

/**
 * Generates sample JSON datasets and syncs shared widget/styles into `showcase/`
 * so the promotional showcase site can be hosted directly on GitHub Pages.
 */
export async function buildShowcase({
  cwd = DEFAULT_ROOT,
  referenceDate = new Date(),
  quiet = false
} = {}) {
  const root = path.resolve(cwd);
  const showcaseDir = path.join(root, 'showcase');
  const dataDir = path.join(showcaseDir, 'data');
  await fs.mkdir(dataDir, { recursive: true });

  // Sync canonical widget & site stylesheet from site/ (or package root)
  const siteRoot = await fs
    .access(path.join(root, 'site', 'github-stats-widget.js'))
    .then(() => path.join(root, 'site'))
    .catch(() => path.join(PACKAGE_ROOT, 'site'));

  const syncedFiles = [
    { src: path.join(siteRoot, 'github-stats-widget.js'), dest: path.join(showcaseDir, 'github-stats-widget.js') },
    { src: path.join(siteRoot, 'styles.css'), dest: path.join(showcaseDir, 'site-styles.css') }
  ];

  for (const item of syncedFiles) {
    await fs.copyFile(item.src, item.dest);
  }

  const duo = generateDemoStats({ referenceDate });
  const triple = generateTripleAccountDemoStats({ referenceDate });

  const duoPath = path.join(dataDir, 'duo-builder.json');
  const triplePath = path.join(dataDir, 'triple-stack.json');

  const duoJson = JSON.stringify(duo);
  const tripleJson = JSON.stringify(triple);

  await fs.writeFile(duoPath, duoJson, 'utf8');
  await fs.writeFile(triplePath, tripleJson, 'utf8');

  if (!quiet) {
    const duoKb = (Buffer.byteLength(duoJson, 'utf8') / 1024).toFixed(1);
    const tripleKb = (Buffer.byteLength(tripleJson, 'utf8') / 1024).toFixed(1);
    console.log(`✓ Synced showcase/github-stats-widget.js & showcase/site-styles.css`);
    console.log(`✓ Wrote showcase/data/duo-builder.json (${duoKb} KB)`);
    console.log(`✓ Wrote showcase/data/triple-stack.json (${tripleKb} KB)`);
  }

  return {
    showcaseDir,
    files: [
      path.join(showcaseDir, 'github-stats-widget.js'),
      path.join(showcaseDir, 'site-styles.css'),
      duoPath,
      triplePath
    ]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildShowcase().catch((err) => {
    console.error(`Error building showcase: ${err.message}`);
    process.exit(1);
  });
}
