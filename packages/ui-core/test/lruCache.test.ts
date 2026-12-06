import test from 'node:test';
import assert from 'node:assert/strict';
import { LruCache } from '../src/ui/lruCache.ts';

test('LruCache: basic set, get, has, size, and iterators', () => {
  const cache = new LruCache<string, number>(3);
  assert.equal(cache.size, 0);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.has('a'), false);

  assert.equal(cache.set('a', 1), cache);
  cache.set('b', 2).set('c', 3);

  assert.equal(cache.size, 3);
  assert.equal(cache.has('b'), true);
  assert.deepEqual([...cache.keys()], ['a', 'b', 'c']);
  assert.deepEqual([...cache.values()], [1, 2, 3]);
  assert.deepEqual([...cache.entries()], [
    ['a', 1],
    ['b', 2],
    ['c', 3],
  ]);
});

test('LruCache: evicts least-recently-used entry when exceeding capacity', () => {
  const cache = new LruCache<string, number>(2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);

  assert.equal(cache.size, 2);
  assert.equal(cache.has('a'), false);
  assert.equal(cache.get('b'), 2);
  assert.equal(cache.get('c'), 3);
});

test('LruCache: get refreshes recency', () => {
  const cache = new LruCache<string, number>(2);
  cache.set('a', 1);
  cache.set('b', 2);

  // Accessing 'a' makes 'b' the least recently used
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3);

  assert.equal(cache.has('b'), false);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('LruCache: set on existing key updates value and refreshes recency', () => {
  const cache = new LruCache<string, number>(2);
  cache.set('a', 1);
  cache.set('b', 2);

  // Updating 'a' makes 'b' the least recently used
  cache.set('a', 10);
  cache.set('c', 3);

  assert.equal(cache.has('b'), false);
  assert.equal(cache.get('a'), 10);
  assert.equal(cache.get('c'), 3);
});

test('LruCache: delete and clear', () => {
  const cache = new LruCache<string, number>(3);
  cache.set('a', 1).set('b', 2).set('c', 3);

  assert.equal(cache.delete('b'), true);
  assert.equal(cache.delete('b'), false);
  assert.equal(cache.size, 2);
  assert.equal(cache.has('b'), false);

  cache.clear();
  assert.equal(cache.size, 0);
  assert.deepEqual([...cache.keys()], []);
});

test('LruCache: capacity=1 edge case and non-positive guard', () => {
  const single = new LruCache<string, string>(1);
  single.set('a', 'first');
  assert.equal(single.get('a'), 'first');
  single.set('b', 'second');
  assert.equal(single.size, 1);
  assert.equal(single.has('a'), false);
  assert.equal(single.get('b'), 'second');

  const guarded = new LruCache<string, string>(0);
  guarded.set('x', 'one');
  guarded.set('y', 'two');
  assert.equal(guarded.size, 1);
  assert.equal(guarded.has('x'), false);
  assert.equal(guarded.get('y'), 'two');
});
