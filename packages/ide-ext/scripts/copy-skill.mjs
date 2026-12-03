import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const destDir = path.resolve(__dirname, '../resources/ultimate-diagram');

const IGNORED = new Set([
  '.git',
  'node_modules',
  '.github',
  'agent',
  '.agents',
  '.claude',
  'dev',
  'bin',
  'docs',
  'skills-lock.json',
  '__pycache__',
  '.gitignore',
  'theme.json',
]);

function resolveSkillSource() {
  const candidates = [
    path.join(repoRoot, 'node_modules', 'ultimate-diagram'),
    path.join(repoRoot, 'packages', 'ui-core', 'node_modules', 'ultimate-diagram'),
    path.resolve(repoRoot, '..', 'ultimate-diagraming-skill'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'SKILL.md')) && fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  throw new Error(
    `Could not locate ultimate-diagram skill package. Checked:\n${candidates.map((c) => `  - ${c}`).join('\n')}`
  );
}

function copyFiltered(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (IGNORED.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyFiltered(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const srcDir = resolveSkillSource();
fs.rmSync(destDir, { recursive: true, force: true });
copyFiltered(srcDir, destDir);
const pkg = JSON.parse(fs.readFileSync(path.join(destDir, 'package.json'), 'utf8'));
console.log(`Copied ultimate-diagram v${pkg.version} skill bundle to packages/ide-ext/resources/ultimate-diagram/`);
