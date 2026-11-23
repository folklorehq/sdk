// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const ANSWER_DEFAULT_LIMIT = 8;
export const ANSWER_MAX_LIMIT = 20;
export const ASK_QUESTION_MAX_CHARS = 2_000;
// The enclave truncates every preview to this before it leaves the index (enclave EnclaveFactRetriever
// imports this same constant; answerer CITATION_SNIPPET_LIMIT); the bound is asserted on the wire so an
// over-long body can't ride the field.
export const SNIPPET_MAX_CHARS = 280;

/** A single audience-gated fact hit — content-free metadata plus a decrypted snippet the caller is allowed to see. */
export const searchResultSchema = z.object({
  id: z.string(),
  kind: z.string(),
  occurredAt: z.string(),
  sourceId: z.string(),
  sourceKind: z.string(),
  distance: z.number(),
  snippet: z.string().max(SNIPPET_MAX_CHARS).optional(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchResponseSchema = z.object({
  query: z.string(),
  results: z.array(searchResultSchema),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/** Why an answer abstained: no fact matched, the lens held none, the answer cited none, or the workspace's question capacity was spent so only sources were returned. */
export const abstainReasonSchema = z.enum([
  'no_context',
  'no_citations',
  'outside_lens',
  'capacity',
]);
export type AbstainReason = z.infer<typeof abstainReasonSchema>;
