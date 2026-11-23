// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { abstainReasonSchema } from '../src/search.js';

describe('abstain reasons', () => {
  it('parses each closed abstain reason and refuses any other', () => {
    for (const reason of ['no_context', 'no_citations', 'outside_lens', 'capacity']) {
      expect(abstainReasonSchema.parse(reason)).toBe(reason);
    }
    expect(abstainReasonSchema.safeParse('because').success).toBe(false);
  });
});
