import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRegion, mapRegionToNatural } from '../src/ui/snipCapture.ts';

const B = { width: 100, height: 50 };

test('clampRegion normalises negative drags', () => {
  assert.deepEqual(clampRegion({ x: 60, y: 40, width: -30, height: -20 }, B), {
    x: 30, y: 20, width: 30, height: 20,
  });
});

test('clampRegion clips to bounds', () => {
  assert.deepEqual(clampRegion({ x: -10, y: -5, width: 200, height: 100 }, B), {
    x: 0, y: 0, width: 100, height: 50,
  });
  assert.deepEqual(clampRegion({ x: 90, y: 45, width: 30, height: 30 }, B), {
    x: 90, y: 45, width: 10, height: 5,
  });
});

test('clampRegion keeps zero size', () => {
  assert.deepEqual(clampRegion({ x: 10, y: 10, width: 0, height: 0 }, B), {
    x: 10, y: 10, width: 0, height: 0,
  });
  assert.equal(clampRegion({ x: 500, y: 500, width: 10, height: 10 }, B).width, 0);
});

test('mapRegionToNatural scales up and down', () => {
  assert.deepEqual(
    mapRegionToNatural({ x: 10, y: 5, width: 20, height: 10 }, B, { width: 400, height: 200 }),
    { x: 40, y: 20, width: 80, height: 40 }
  );
  assert.deepEqual(
    mapRegionToNatural({ x: 10, y: 10, width: 40, height: 20 }, B, { width: 50, height: 25 }),
    { x: 5, y: 5, width: 20, height: 10 }
  );
});

test('mapRegionToNatural rounds and clamps', () => {
  const r = mapRegionToNatural({ x: 1, y: 1, width: 1, height: 1 }, { width: 3, height: 3 }, { width: 10, height: 10 });
  assert.deepEqual(r, { x: 3, y: 3, width: 4, height: 4 });
  const c = mapRegionToNatural({ x: 90, y: 40, width: 50, height: 50 }, B, { width: 200, height: 100 });
  assert.equal(c.x + c.width, 200);
  assert.equal(c.y + c.height, 100);
  assert.ok(mapRegionToNatural({ x: 0, y: 0, width: 0, height: 0 }, B, B).width >= 1);
});

test('findSnipTarget returns the plain HTML page iframe', async () => {
  const { findSnipTarget } = await import('../src/ui/snipCapture.ts');
  const frame = { id: 'f' };
  const card = {
    querySelector: (sel: string) => (sel === 'iframe.sb-html-page-iframe' ? frame : null),
  };
  const from = {
    closest: (sel: string) => (sel === '.sb-html-page-card' ? card : null),
    matches: () => false,
  };
  const t = findSnipTarget(from as unknown as Element);
  assert.deepEqual(t, { kind: 'iframe', el: frame });
});

test('looksLikeSvg ignores binary images with embedded svg metadata and detects real SVG text', async () => {
  const { looksLikeSvg } = await import('../src/ui/snipCapture.ts');
  const jpegWithXmpSvg = new TextEncoder().encode('\xff\xd8\xff\xe1<x:xmpmeta><svg/></x:xmpmeta>');
  assert.equal(looksLikeSvg(jpegWithXmpSvg), false);
  const pngWithNul = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x3c, 0x73, 0x76, 0x67, 0x3e]);
  assert.equal(looksLikeSvg(pngWithNul), false);
  assert.equal(looksLikeSvg(new TextEncoder().encode('  <?xml version="1.0"?><svg viewBox="0 0 10 10"></svg>')), true);
  assert.equal(looksLikeSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), true);
});
