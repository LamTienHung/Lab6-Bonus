import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFrameBatcher } from '../../src/lib/frameBatcher';

let frames: Map<number, () => void>;
const runFrame = () => {
  const due = [...frames.values()];
  frames.clear();
  due.forEach((cb) => cb());
};

beforeEach(() => {
  frames = new Map();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => (frames.set(++id, cb), id));
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => frames.delete(handle));
});
afterEach(() => vi.unstubAllGlobals());

it('commits once per frame, in order, whatever the token count', () => {
  const commit = vi.fn();
  const batcher = createFrameBatcher(commit);
  for (let i = 0; i < 500; i++) batcher.push('x');
  expect(commit).not.toHaveBeenCalled();
  runFrame();
  batcher.push('y');
  runFrame();
  expect(commit.mock.calls).toEqual([['x'.repeat(500)], ['y']]);
});

it('flush delivers the tail at once; cancel drops it; neither fires again later', () => {
  const commit = vi.fn();
  const batcher = createFrameBatcher(commit);
  batcher.push('tail');
  batcher.flush();
  runFrame();
  expect(commit.mock.calls).toEqual([['tail']]);
  batcher.push('dropped');
  batcher.cancel();
  runFrame();
  expect(commit).toHaveBeenCalledTimes(1);
});
