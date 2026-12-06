// Builds the Marketplace README (packages/ide-ext/README.md) from the repository's root README.md,
// so the two never drift. Edit the root README, not the generated one.
//   node scripts/sync-readme.mjs          write the extension README
//   node scripts/sync-readme.mjs --check  fail if it is out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_README = path.resolve(__dirname, '../../../README.md');
const EXT_README = path.resolve(__dirname, '../README.md');
const RAW = 'https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/';
const REPO = 'https://github.com/khanhchungoc/ultimate-spec-workspace/blob/main/';

export function buildExtensionReadme(source) {
  const body = source
    .replace(/\r\n/g, '\n')
    // Developer-only sections stay out of the Marketplace page.
    .replace(/\n?<!-- ext-readme:skip-start -->[\s\S]*?<!-- ext-readme:skip-end -->\n?/g, '\n')
    // The Marketplace cannot resolve repository-relative paths: point images at raw files, links at GitHub.
    .replace(/(!\[[^\]]*\]\()(?!https?:|#)([^)]+)\)/g, (_, head, p) => `${head}${RAW}${p})`)
    .replace(/((?<!!)\[[^\]]*\]\()(?!https?:|#)([^)]+)\)/g, (_, head, p) => `${head}${REPO}${p})`)
    .replace(/\n{3,}/g, '\n\n');
  return `<!-- Generated from the repository's README.md by scripts/sync-readme.mjs. Edit that file instead. -->\n\n${body}`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const next = buildExtensionReadme(fs.readFileSync(ROOT_README, 'utf8'));
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(EXT_README) ? fs.readFileSync(EXT_README, 'utf8') : '';
    if (current !== next) {
      console.error('packages/ide-ext/README.md is out of date. Run: node packages/ide-ext/scripts/sync-readme.mjs');
      process.exit(1);
    }
  } else {
    fs.writeFileSync(EXT_README, next);
  }
}
