import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyDocxImage, placeholderImageUrl } from '../src/previews/docxImages.ts';
import { parseTabStops, symbolToText, tabWidth } from '../src/previews/docxLayout.ts';
import { floatOffset, parseVmlStyle, vmlBox, vmlGroupFrame, vmlLengthToPoints } from '../src/previews/docxVml.ts';

const bytes = (...values: number[]) => Uint8Array.from(values);

test('classifyDocxImage reads the content of a picture, not its name', () => {
  assert.equal(classifyDocxImage(bytes(0x89, 0x50, 0x4e, 0x47)), 'web');
  assert.equal(classifyDocxImage(new TextEncoder().encode('<svg xmlns="x"/>')), 'web');
  const emf = new Uint8Array(44);
  emf[0] = 1;
  emf.set(new TextEncoder().encode(' EMF'), 40);
  assert.equal(classifyDocxImage(emf), 'metafile');
  assert.equal(classifyDocxImage(bytes(0xd7, 0xcd, 0xc6, 0x9a)), 'metafile');
  assert.equal(classifyDocxImage(bytes(1, 0, 9, 0)), 'metafile');
  assert.equal(classifyDocxImage(bytes(0x49, 0x49, 0x2a, 0)), 'unknown'); // TIFF
  assert.equal(classifyDocxImage(bytes()), 'unknown');
  assert.match(placeholderImageUrl('No preview.'), /^data:image\/svg\+xml,/);
});

test('tabWidth places text at left, center and right tab stops', () => {
  const stops = parseTabStops('center,200,none;right,400,dot');
  assert.deepEqual(stops[1], { align: 'right', position: 400, leader: 'dot' });
  assert.deepEqual(tabWidth(stops, 50, 40, 450), { width: 130, leader: 'none' });
  assert.deepEqual(tabWidth(stops, 220, 30, 450), { width: 150, leader: 'dot' });
  // A stop past the end of the line stops at the end of the line.
  assert.equal(tabWidth(stops, 220, 30, 380).width, 130);
  // Text that is too long for the stop does not get a negative width.
  assert.equal(tabWidth(stops, 220, 300, 450).width, 0);
  // Past the last stop, tabs go to each half inch.
  assert.equal(tabWidth([], 40, 0, 450).width, 32);
  assert.equal(tabWidth([], 36, 0, 450).width, 36);
});

test('VML places are read in points, inside and outside a group', () => {
  assert.equal(vmlLengthToPoints('1in'), 72);
  assert.equal(vmlLengthToPoints('.75pt'), 0.75);
  assert.equal(vmlLengthToPoints(undefined), 0);
  const group = vmlBox(parseVmlStyle('margin-left:10pt; width:200pt; HEIGHT:100pt'), null);
  assert.deepEqual(group, { x: 10, y: 0, width: 200, height: 100 });
  const frame = vmlGroupFrame(group, '1000,0', '4000,2000');
  assert.deepEqual(vmlBox(parseVmlStyle('left:3000;top:1000;width:2000;height:1000'), frame), {
    x: 110,
    y: 50,
    width: 100,
    height: 50,
  });
});

test('floatOffset counts from the page, the margin or the text', () => {
  const page = { size: 600, start: 70, end: 50 };
  assert.equal(floatOffset({ offset: 0, align: 'right', relative: 'page', size: 100 }, page, false), 500);
  assert.equal(floatOffset({ offset: 0, align: 'center', relative: 'margin', size: 100 }, page, false), 260);
  assert.equal(floatOffset({ offset: 20, size: 100 }, page, true), 20);
  assert.equal(floatOffset({ offset: 90, relative: 'page', size: 100 }, page, true), 20);
});

test('symbolToText replaces the characters of symbol fonts', () => {
  assert.equal(symbolToText('Symbol', 0xf0b7), '•');
  assert.equal(symbolToText('Wingdings', 0xf0fe), '☑');
  assert.equal(symbolToText('Arial', 0xf0b7), null);
});
