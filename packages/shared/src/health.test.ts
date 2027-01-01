import { describe, expect, it } from 'vitest';
import { readDeployment, readRelease } from './health.ts';

describe('readRelease', () => {
  it('is the short commit, or nothing when nobody gave one', () => {
    expect(readRelease({ COMMIT: 'f0295ceeb167174713c0e7984ca4c06ec0000000' })).toBe('f0295ce');
    expect(readRelease({ COMMIT: '', BUILD_COMMIT: '8184b5c' })).toBe('8184b5c');
    expect(readRelease({ BUILD_COMMIT: '' })).toBeUndefined();
    expect(readRelease({})).toBeUndefined();
  });
});

describe('readDeployment', () => {
  it('takes the commit from the image, or else from the deploy script', () => {
    expect(readDeployment({ COMMIT: 'a', BUILD_COMMIT: 'b' }).commit).toBe('a');
    expect(readDeployment({ COMMIT: '', BUILD_COMMIT: 'b' }).commit).toBe('b');
    expect(readDeployment({}).commit).toBe('unknown');
  });

  it('takes only a whole number above zero as the number of the deploy', () => {
    expect(readDeployment({ DEPLOY_NUMBER: '12' }).deployNumber).toBe(12);
    for (const wrong of [undefined, '', '0', '-1', '1.5', 'twelve']) {
      expect(readDeployment({ DEPLOY_NUMBER: wrong }).deployNumber).toBeNull();
    }
  });
});
