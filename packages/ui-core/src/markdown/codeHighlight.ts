import hljs from 'highlight.js/lib/core';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import graphql from 'highlight.js/lib/languages/graphql';
import http from 'highlight.js/lib/languages/http';
import kotlin from 'highlight.js/lib/languages/kotlin';
import makefile from 'highlight.js/lib/languages/makefile';
import nginx from 'highlight.js/lib/languages/nginx';
import php from 'highlight.js/lib/languages/php';
import properties from 'highlight.js/lib/languages/properties';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import swift from 'highlight.js/lib/languages/swift';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import powershell from 'highlight.js/lib/languages/powershell';
import protobuf from 'highlight.js/lib/languages/protobuf';
import python from 'highlight.js/lib/languages/python';
import csharp from 'highlight.js/lib/languages/csharp';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('c', c);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('go', go);
hljs.registerLanguage('graphql', graphql);
hljs.registerLanguage('http', http);
hljs.registerLanguage('kotlin', kotlin);
hljs.registerLanguage('makefile', makefile);
hljs.registerLanguage('nginx', nginx);
hljs.registerLanguage('php', php);
hljs.registerLanguage('properties', properties);
hljs.registerLanguage('ruby', ruby);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('scss', scss);
hljs.registerLanguage('swift', swift);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('ini', ini);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('powershell', powershell);
hljs.registerLanguage('protobuf', protobuf);
hljs.registerLanguage('python', python);
hljs.registerLanguage('csharp', csharp);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);

/** File extensions / fence tags that highlight.js does not know by alias. */
const LANG_ALIASES: Record<string, string> = {
  log: 'plaintext',
  txt: 'plaintext',
  text: 'plaintext',
  proto: 'protobuf',
  yml: 'yaml',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  mjs: 'javascript',
  cjs: 'javascript',
  jsonc: 'json',
  bpmn: 'xml',
  dmn: 'xml',
  drawio: 'xml',
  svg: 'xml',
  gql: 'graphql',
  env: 'properties',
  dotenv: 'properties',
  conf: 'nginx',
  'c++': 'cpp',
  hpp: 'cpp',
  mk: 'makefile',
  mmd: 'plaintext',
  mermaid: 'plaintext',
};

export function resolveLanguage(lang: string): string | null {
  const key = lang.trim().toLowerCase();
  if (!key) return null;
  const name = LANG_ALIASES[key] ?? key;
  return hljs.getLanguage(name) ? name : null;
}

/**
 * Returns highlighted, HTML-escaped code for a known language, or null so the
 * caller falls back to plain escaped text. Never auto-detects: unlabeled code stays plain.
 */
export function highlightCode(code: string, lang: string | null | undefined): string | null {
  const name = lang ? resolveLanguage(lang) : null;
  if (!name || name === 'plaintext') return null;
  try {
    return hljs.highlight(code, { language: name, ignoreIllegals: true }).value;
  } catch {
    return null;
  }
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;

/**
 * Highlights a whole Markdown file: Markdown syntax for the prose and each fenced block in its own language
 * (highlight.js alone would paint a fenced block as one colour).
 */
export function highlightMarkdownSource(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const md = (s: string) => (s ? (highlightCode(s, 'markdown') ?? esc(s)) : '');
  const marker = (s: string) => `<span class="hljs-code">${esc(s)}</span>`;
  const lines = text.split(/(?<=\n)/);
  let out = '';
  let prose = '';
  let i = 0;
  while (i < lines.length) {
    const open = FENCE_OPEN.exec(lines[i]);
    if (!open) {
      prose += lines[i++];
      continue;
    }
    out += md(prose);
    prose = '';
    const fence = open[1];
    const closer = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
    let j = i + 1;
    while (j < lines.length && !closer.test(lines[j])) j++;
    const body = lines.slice(i + 1, j).join('');
    out += marker(lines[i]) + (highlightCode(body, open[2]) ?? esc(body));
    if (j < lines.length) out += marker(lines[j]);
    i = j + 1;
  }
  return out + md(prose);
}
