import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, bitmapBytes, budgetBytes } from '../src/prefetch.js';

test('forward: current, next, previous, then further ahead', () => {
  assert.deepEqual(plan(5, 20), [5, 6, 4, 7, 8, 9]);
});

test('backward travel looks the other way', () => {
  assert.deepEqual(plan(5, 20, { dir: -1 }), [5, 4, 6, 3, 2, 1]);
});

test('wraps around the ends when looping, stops at them when not', () => {
  assert.deepEqual(plan(19, 20), [19, 0, 18, 1, 2, 3]);
  assert.deepEqual(plan(19, 20, { loop: false }), [19, 18]);
  assert.deepEqual(plan(0, 20, { loop: false, dir: -1 }), [0, 1]);
});

test('small folders: no index twice', () => {
  assert.deepEqual(plan(0, 1), [0]);
  assert.deepEqual(plan(1, 3), [1, 2, 0]);
  assert.deepEqual(plan(0, 0), []);
  assert.deepEqual(plan(-1, 5), []);
});

test('memory budget: stops adding at the limit, but always keeps the current image', () => {
  const size = () => 100;
  assert.deepEqual(plan(5, 20, { size, budget: 350 }), [5, 6, 4]);
  assert.deepEqual(plan(5, 20, { size, budget: 50 }), [5], 'current kept even over budget');
});

test('home screen asks for the selected image and the next one only', () => {
  assert.deepEqual(plan(3, 10, { ahead: 1, behind: 0 }), [3, 4]);
});

test('sizes and budget', () => {
  assert.equal(bitmapBytes({ width: 6000, height: 4000 }), 96e6);
  assert.equal(bitmapBytes({}), 96e6, 'unknown size counts as 24 MP');
  assert.equal(budgetBytes(8), 2 ** 30);
  assert.equal(budgetBytes(0.5), 256 * 2 ** 20);
  assert.equal(budgetBytes(64), 1.5 * 2 ** 30);
});
