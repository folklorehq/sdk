// SPDX-License-Identifier: Apache-2.0
export type DocumentBodyMode = 'off' | 'census' | 'ingest';

// Stands in for a keyed revision tag until the enclave substitutes it, so a connector never holds the key.
export const REVISION_TAG_PLACEHOLDER = '{rev}';
