import test from 'node:test';
import assert from 'node:assert/strict';
import { highlightCode, resolveLanguage } from '../src/markdown/codeHighlight.ts';

test('fence tags and file extensions resolve to a registered language', () => {
  const cases: Record<string, string> = {
    go: 'go', golang: 'go', rs: 'rust', rust: 'rust', kt: 'kotlin', kotlin: 'kotlin', php: 'php', rb: 'ruby',
    scss: 'scss', cpp: 'cpp', 'c++': 'cpp', c: 'c', h: 'c', swift: 'swift', nginx: 'nginx', conf: 'nginx',
    makefile: 'makefile', mk: 'makefile', make: 'makefile', properties: 'properties', env: 'properties',
    http: 'http', graphql: 'graphql', gql: 'graphql', dockerfile: 'dockerfile', docker: 'dockerfile',
    yml: 'yaml', sh: 'bash', ' JSON ': 'json',
  };
  for (const tag of Object.keys(cases)) assert.ok(resolveLanguage(tag), tag);
  assert.equal(resolveLanguage('conf'), 'nginx');
  assert.equal(resolveLanguage('env'), 'properties');
  assert.equal(resolveLanguage('nope'), null);
  assert.equal(resolveLanguage(''), null);
});

test('new languages produce highlighted markup', () => {
  assert.match(highlightCode('func main() { return }', 'go') ?? '', /hljs-keyword/);
  assert.match(highlightCode('GET /api HTTP/1.1', 'http') ?? '', /hljs-/);
  assert.match(highlightCode('FROM node:20', 'dockerfile') ?? '', /hljs-keyword/);
});
