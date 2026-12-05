// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  base64Ed25519PublicKeySchema,
  base64Ed25519SignatureSchema,
  digest64Schema,
  measurement96Schema,
} from './shared.js';

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_MODEL_ID_LENGTH = 256;
const MAX_ROUTE_LENGTH = 2_048;
const MAX_POLICY_ITEMS = 32;
const identifierSchema = z
  .string()
  .min(1)
  .max(MAX_IDENTIFIER_LENGTH)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const digestSchema = digest64Schema;
const kmsKeyArnSchema = z
  .string()
  .regex(
    /^arn:[a-z0-9-]+:kms:[a-z0-9-]+:\d{12}:key\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
const measurementSchema = measurement96Schema;
const rawEd25519PublicKeySchema = base64Ed25519PublicKeySchema;
const ed25519SignatureSchema = base64Ed25519SignatureSchema;
const nonceSchema = rawEd25519PublicKeySchema;
const positiveSafeIntegerSchema = z.number().int().safe().positive();
const providerModelSchema = z
  .string()
  .min(3)
  .max(MAX_MODEL_ID_LENGTH)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*\/[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const routeSchema = z
  .string()
  .min(1)
  .max(MAX_ROUTE_LENGTH)
  .regex(
    /^\/(?:[A-Za-z0-9][A-Za-z0-9._~!$&'()*+,;=:@-]*(?:\/[A-Za-z0-9][A-Za-z0-9._~!$&'()*+,;=:@-]*)*)?$/,
  );

const spkiPinSchema = digestSchema;
const MAX_TLS_LEAF_PINS = 4;
const tlsLeafPinsSchema = z.array(digestSchema).min(1).max(MAX_TLS_LEAF_PINS);

function isExactHttpsOrigin(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.pathname === '/' &&
      parsed.search === '' &&
      parsed.hash === '' &&
      parsed.origin === value
    );
  } catch {
    return false;
  }
}

function sortedUnique(values: readonly string[]): boolean {
  return values.every((value, index) => {
    const previous = values[index - 1];
    return index === 0 || (previous !== undefined && previous < value);
  });
}

function addSortedIssue(
  context: z.RefinementCtx,
  path: Array<string | number>,
  message: string,
): void {
  context.addIssue({ code: z.ZodIssueCode.custom, message, path });
}

function rejectFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  context: z.RefinementCtx,
): void {
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(value, field)) {
      addSortedIssue(context, [field], `${field} is not part of the official ACI/1 wire shape`);
    }
  }
}

const exactHttpsOriginSchema = z.string().min(1).max(2_048).refine(isExactHttpsOrigin);

const receiptKeySchema = z
  .object({
    keyId: identifierSchema,
    algorithm: z.literal('Ed25519'),
    publicKey: rawEd25519PublicKeySchema,
  })
  .strict();

export type InferenceSigningKeyV1 = z.infer<typeof receiptKeySchema>;

export const inferenceModelRoleSchema = z.enum(['embed', 'generate', 'judge', 'critique']);
export type InferenceModelRole = z.infer<typeof inferenceModelRoleSchema>;

const roleModelSchema = z
  .object({
    model: providerModelSchema,
    revision: identifierSchema,
  })
  .strict();

export type InferenceRoleModelV1 = z.infer<typeof roleModelSchema>;

const roleModelsSchema = z
  .object({
    embed: roleModelSchema,
    generate: roleModelSchema,
    judge: roleModelSchema,
    critique: roleModelSchema,
  })
  .strict();

const permittedModelSchema = z
  .object({
    model: providerModelSchema,
    revision: identifierSchema,
  })
  .strict();

export const inferenceTrustPolicyV1Schema = z
  .object({
    version: z.literal(1),
    generation: positiveSafeIntegerSchema,
    origin: exactHttpsOriginSchema,
    route: routeSchema,
    redirectOrigins: z.array(exactHttpsOriginSchema).max(MAX_POLICY_ITEMS),
    tlsSpkiSha256: z.array(spkiPinSchema).min(1).max(2),
    workloadId: identifierSchema,
    quoteRootDigests: z.array(digestSchema).min(1).max(MAX_POLICY_ITEMS),
    workloadMeasurements: z.array(measurementSchema).min(1).max(MAX_POLICY_ITEMS),
    attestationKeys: z.array(receiptKeySchema).min(1).max(MAX_POLICY_ITEMS),
    receiptKeys: z.array(receiptKeySchema).min(1).max(MAX_POLICY_ITEMS),
    permittedModels: z.array(permittedModelSchema).min(1).max(MAX_POLICY_ITEMS),
    roleModels: roleModelsSchema,
  })
  .strict()
  .superRefine((policy, context) => {
    if (!sortedUnique(policy.redirectOrigins)) {
      addSortedIssue(context, ['redirectOrigins'], 'redirect origins must be sorted and unique');
    }
    if (!sortedUnique(policy.tlsSpkiSha256)) {
      addSortedIssue(context, ['tlsSpkiSha256'], 'TLS SPKI pins must be sorted and unique');
    }
    if (!sortedUnique(policy.quoteRootDigests)) {
      addSortedIssue(context, ['quoteRootDigests'], 'quote roots must be sorted and unique');
    }
    if (!sortedUnique(policy.workloadMeasurements)) {
      addSortedIssue(
        context,
        ['workloadMeasurements'],
        'workload measurements must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.attestationKeys.map((key) => key.keyId))) {
      addSortedIssue(context, ['attestationKeys'], 'attestation keys must be sorted and unique');
    }
    if (!sortedUnique(policy.receiptKeys.map((key) => key.keyId))) {
      addSortedIssue(context, ['receiptKeys'], 'receipt keys must be sorted and unique');
    }
    if (
      !sortedUnique(policy.permittedModels.map((model) => `${model.model}\u0000${model.revision}`))
    ) {
      addSortedIssue(context, ['permittedModels'], 'permitted models must be sorted and unique');
    }
    for (const role of inferenceModelRoleSchema.options) {
      const binding = policy.roleModels[role];
      if (
        !policy.permittedModels.some(
          (model) => model.model === binding.model && model.revision === binding.revision,
        )
      ) {
        addSortedIssue(
          context,
          ['roleModels', role],
          'role model must also be present in permittedModels',
        );
      }
    }
  });
export type InferenceTrustPolicyV1 = z.infer<typeof inferenceTrustPolicyV1Schema>;

export interface InferenceAttestationV1PayloadInput {
  workloadId: string;
  workloadKeysetDigest: string;
  channelKeyDigest: string;
  quoteRootDigest: string;
  workloadMeasurement: string;
  receiptKeysetDigest: string;
  trustPolicyGeneration: number;
  route: string;
  signerKeyId: string;
}

export function inferenceAttestationV1Payload(input: InferenceAttestationV1PayloadInput): string {
  return [
    'folklore.inference-attestation.v1',
    input.workloadId,
    input.workloadKeysetDigest,
    input.channelKeyDigest,
    input.quoteRootDigest,
    input.workloadMeasurement,
    input.receiptKeysetDigest,
    input.trustPolicyGeneration,
    input.route,
    input.signerKeyId,
  ].join('\u0000');
}

export function inferenceReceiptKeysetV1Payload(keys: readonly InferenceSigningKeyV1[]): string {
  const parsed = keys.map((key) => receiptKeySchema.parse(key));
  const sorted = [...parsed].sort((left, right) =>
    left.keyId < right.keyId ? -1 : left.keyId > right.keyId ? 1 : 0,
  );
  return [
    'folklore.inference-receipt-keyset.v1',
    ...sorted.flatMap((key) => [key.keyId, key.algorithm, key.publicKey]),
  ].join('\u0000');
}

export const inferenceReceiptV1Schema = z
  .object({
    version: z.literal(1),
    requestSha256: digestSchema,
    responseSha256: digestSchema,
    model: providerModelSchema,
    modelRevision: identifierSchema,
    nonce: nonceSchema,
    channelKeyDigest: digestSchema,
    workloadId: identifierSchema,
    route: routeSchema,
    trustPolicyGeneration: positiveSafeIntegerSchema,
    sequence: positiveSafeIntegerSchema,
    signerKeyId: identifierSchema,
    algorithm: z.literal('Ed25519'),
    signature: ed25519SignatureSchema,
  })
  .strict();
export type InferenceReceiptV1 = z.infer<typeof inferenceReceiptV1Schema>;

export function inferenceReceiptV1Payload(input: InferenceReceiptV1): string {
  return [
    'folklore.inference-receipt.v1',
    input.version,
    input.requestSha256,
    input.responseSha256,
    input.model,
    input.modelRevision,
    input.nonce,
    input.channelKeyDigest,
    input.workloadId,
    input.route,
    input.trustPolicyGeneration,
    input.sequence,
    input.signerKeyId,
    input.algorithm,
  ].join('\u0000');
}

const MAX_ACI_STRING_LENGTH = 512;
const MAX_ACI_EVENTS = 128;
const MAX_ACI_CHANNEL_BINDINGS = 8;
const MAX_ACI_V2_EVIDENCE_DATA_LENGTH = 8_000_000;
const MAX_ACI_DURATION_SECONDS = 31_536_000;
const MAX_ACI_CLOCK_SKEW_SECONDS = 3_600;
const MAX_ACI_JSON_DEPTH = 64;
const MAX_ACI_JSON_NODES = 4_096;

export const aciPrefixedDigestSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const MAX_ACI_RAW_EVIDENCE_COMPONENT_BYTES = 1_048_576;
const MAX_ACI_RAW_EVIDENCE_AGGREGATE_BYTES = 4_194_304;
const MAX_ACI_RAW_EVIDENCE_COMPONENT_BASE64_LENGTH =
  Math.ceil(MAX_ACI_RAW_EVIDENCE_COMPONENT_BYTES / 3) * 4;
const canonicalPaddedBase64Schema = z
  .string()
  .min(4)
  .max(MAX_ACI_RAW_EVIDENCE_COMPONENT_BASE64_LENGTH)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
  .refine((value) => {
    const decoded = Buffer.from(value, 'base64');
    return (
      decoded.byteLength <= MAX_ACI_RAW_EVIDENCE_COMPONENT_BYTES &&
      decoded.toString('base64') === value
    );
  });

export interface AciDstackRawEvidenceV1 {
  readonly version: 1;
  readonly format: 'dstack-native-evidence';
  readonly quote_base64: string;
  readonly collateral_base64: string;
  readonly event_log_base64: string;
  readonly vm_config_base64: string;
  readonly session_id: string;
  readonly workload_keyset_digest: string;
}

export const aciDstackRawEvidenceV1Schema: z.ZodType<AciDstackRawEvidenceV1> = z
  .object({
    version: z.literal(1),
    format: z.literal('dstack-native-evidence'),
    quote_base64: canonicalPaddedBase64Schema,
    collateral_base64: canonicalPaddedBase64Schema,
    event_log_base64: canonicalPaddedBase64Schema,
    vm_config_base64: canonicalPaddedBase64Schema,
    session_id: identifierSchema,
    workload_keyset_digest: aciPrefixedDigestSchema,
  })
  .strict()
  .superRefine((evidence, context) => {
    const aggregateBytes = [
      evidence.quote_base64,
      evidence.collateral_base64,
      evidence.event_log_base64,
      evidence.vm_config_base64,
    ].reduce((total, value) => total + Buffer.from(value, 'base64').byteLength, 0);
    if (aggregateBytes > MAX_ACI_RAW_EVIDENCE_AGGREGATE_BYTES) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'raw evidence exceeds size limit' });
    }
  });
const aciReportDataSchema = z.string().regex(/^[0-9a-f]{64}$/);

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

const aciStringSchema = z
  .string()
  .min(1)
  .max(MAX_ACI_STRING_LENGTH)
  .refine((value) => !hasControlCharacters(value));
const aciNullableStringSchema = aciStringSchema.nullable();
const aciPositiveIntegerSchema = z.number().int().safe().positive();
const aciClaimNameSchema = z.enum([
  'tee_attested',
  'no_unattested_accelerators',
  'gpu_attested',
  'tcb_up_to_date',
  'os_known_good',
  'serving_software_known_good',
  'model_weights_provenance',
]);
const aciClaimSourceSchema = z.enum([
  'hardware_proven',
  'verifier_derived',
  'provider_asserted',
  'operator_asserted',
]);
const aciKnownTeeTypeSchema = z.enum(['tdx', 'sev_snp']);

function isExactHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.hash === '' &&
      parsed.search === '' &&
      parsed.href === value
    );
  } catch {
    return false;
  }
}

const aciHttpsUrlSchema = aciStringSchema.refine(isExactHttpsUrl);
const aciOriginSchema = aciStringSchema.refine(isExactHttpsOrigin);
const aciCommitSchema = z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/);
const aciRouteSchema = routeSchema;
const aciModelSchema = z
  .string()
  .min(1)
  .max(MAX_MODEL_ID_LENGTH)
  .refine((value) => !hasControlCharacters(value));
const aciSessionIdSchema = z.string().regex(/^[0-9a-f]{64}$/);
const aciBoundedJsonValueSchema = z.custom<unknown>(
  (value) => validateAciBoundedJson(value, false),
  'expected bounded JSON value',
);
const aciLegacyBoundedJsonObjectSchema = z.custom<Record<string, unknown>>(
  (value) => isAciBoundedJsonObject(value),
  'expected bounded JSON object',
);
const aciProviderEvidenceStringSchema = z
  .string()
  .min(1)
  .max(MAX_ACI_RAW_EVIDENCE_COMPONENT_BYTES)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_ACI_RAW_EVIDENCE_COMPONENT_BYTES)
  .refine((value) => !hasControlCharacters(value));
const aciProviderEvidenceKeySchema = z
  .object({
    role: identifierSchema,
    path: aciStringSchema,
    purpose: aciStringSchema,
    algo: aciStringSchema,
    public_key: aciProviderEvidenceStringSchema,
    kms_public_key: aciProviderEvidenceStringSchema,
    signature_chain: z.array(aciProviderEvidenceStringSchema).min(1).max(4),
  })
  .strict();
const aciPublicProviderEvidenceSchema = z
  .object({
    app_compose: aciProviderEvidenceStringSchema,
    downstream_tls_binding: z
      .object({ domain: aciStringSchema, spki_sha256: digestSchema })
      .strict(),
    event_log: aciProviderEvidenceStringSchema,
    key_custody: z
      .object({
        provider: identifierSchema,
        keys: z.array(aciProviderEvidenceKeySchema).min(1).max(8),
      })
      .strict(),
    quote: aciProviderEvidenceStringSchema,
    quote_report_data: aciProviderEvidenceStringSchema,
    vm_config: aciProviderEvidenceStringSchema,
  })
  .strict()
  .superRefine((evidence, context) => {
    const total = [
      evidence.app_compose,
      evidence.event_log,
      evidence.quote,
      evidence.quote_report_data,
      evidence.vm_config,
      JSON.stringify(evidence.key_custody),
      JSON.stringify(evidence.downstream_tls_binding),
    ].reduce((size, value) => size + Buffer.byteLength(value, 'utf8'), 0);
    if (total > MAX_ACI_RAW_EVIDENCE_AGGREGATE_BYTES) {
      addSortedIssue(context, [], 'provider evidence exceeds aggregate size limit');
    }
  });
export const aciPublicProviderEvidenceV1Schema = aciPublicProviderEvidenceSchema;
export type AciPublicProviderEvidenceV1 = z.infer<typeof aciPublicProviderEvidenceV1Schema>;
const aciEvidenceObjectSchema = z.custom<Record<string, unknown>>((value) => {
  if (aciDstackRawEvidenceV1Schema.safeParse(value).success) return true;
  return aciPublicProviderEvidenceSchema.safeParse(value).success || isAciBoundedJsonObject(value);
}, 'expected evidence object');

const aciPublicKeySchema = z
  .string()
  .min(1)
  .max(MAX_ACI_STRING_LENGTH)
  .refine((value) => !hasControlCharacters(value));

const aciReceiptSigningKeySchema = z
  .object({
    key_id: identifierSchema,
    algo: aciStringSchema,
    public_key: aciPublicKeySchema,
  })
  .strict()
  .superRefine((key, context) => {
    if (key.algo === 'ed25519' && !/^[0-9a-f]{64}$/.test(key.public_key)) {
      addSortedIssue(context, ['public_key'], 'Ed25519 public keys must be 32 bytes');
    }
  });

const aciE2eeAlgorithmSchema = aciStringSchema;

const aciE2eePublicKeySchema = z
  .object({
    key_id: identifierSchema,
    algo: aciE2eeAlgorithmSchema,
    public_key: aciPublicKeySchema,
  })
  .strict()
  .superRefine((key, context) => {
    const length = key.public_key.length;
    if (key.algo === 'x25519-aes-256-gcm-hkdf-sha256' && !/^[0-9a-f]{64}$/.test(key.public_key)) {
      addSortedIssue(context, ['public_key'], 'X25519 public keys must be 32 bytes');
    }
    if (
      key.algo === 'secp256k1-aes-256-gcm-hkdf-sha256' &&
      (!/^[0-9a-f]+$/.test(key.public_key) || ![128, 130].includes(length))
    ) {
      addSortedIssue(context, ['public_key'], 'secp256k1 E2EE public keys must be 64 or 65 bytes');
    }
  });

const aciHostnameSchema = z
  .string()
  .min(1)
  .max(253)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/,
  );

const aciTlsPublicKeySchema = z
  .object({
    spki_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    domain: aciHostnameSchema.optional(),
  })
  .strict();

const aciWorkloadKeysetSchema = z
  .object({
    subject: aciNullableStringSchema.optional(),
    not_after: aciPositiveIntegerSchema,
    receipt_signing_keys: z.array(aciReceiptSigningKeySchema).min(1).max(MAX_POLICY_ITEMS),
    e2ee_public_keys: z.array(aciE2eePublicKeySchema).max(MAX_POLICY_ITEMS),
    tls_public_keys: z.array(aciTlsPublicKeySchema).max(MAX_POLICY_ITEMS).optional(),
  })
  .strict()
  .superRefine((keyset, context) => {
    rejectFields(keyset, ['workload_id', 'workload_identity', 'keyset_epoch'], context);
    const receiptIds = keyset.receipt_signing_keys.map((key) => key.key_id);
    const e2eeIds = keyset.e2ee_public_keys.map((key) => key.key_id);
    const receiptPublicKeys = keyset.receipt_signing_keys.map((key) => key.public_key);
    const e2eePublicKeys = keyset.e2ee_public_keys.map((key) => key.public_key);
    if (new Set(receiptIds).size !== receiptIds.length) {
      addSortedIssue(context, ['receipt_signing_keys'], 'receipt key ids must be unique');
    }
    if (new Set(e2eeIds).size !== e2eeIds.length) {
      addSortedIssue(context, ['e2ee_public_keys'], 'E2EE key ids must be unique');
    }
    if (receiptPublicKeys.some((key) => e2eePublicKeys.includes(key))) {
      addSortedIssue(context, ['e2ee_public_keys'], 'operational keys must be distinct by role');
    }
  });

const aciSourceProvenanceSchema = z
  .object({
    repo_url: aciHttpsUrlSchema.nullable().optional(),
    repo_commit: aciCommitSchema.nullable().optional(),
    image_digest: aciPrefixedDigestSchema.nullable().optional(),
    image_provenance: aciBoundedJsonValueSchema.optional(),
  })
  .catchall(aciBoundedJsonValueSchema);

const aciServiceCapabilitiesSchema = z
  .object({
    supported_e2ee_versions: z.array(aciStringSchema).max(4).optional(),
  })
  .catchall(aciBoundedJsonValueSchema);

const aciAttestationSchema = z
  .object({
    tee_type: aciKnownTeeTypeSchema,
    workload_keyset: aciWorkloadKeysetSchema,
    report_data: aciReportDataSchema,
    source_provenance: aciSourceProvenanceSchema.nullable().optional(),
    evidence: aciEvidenceObjectSchema.optional(),
  })
  .catchall(aciBoundedJsonValueSchema)
  .superRefine((attestation, context) => {
    rejectFields(
      attestation,
      ['vendor', 'freshness', 'keyset_endorsement', 'workload_id'],
      context,
    );
  });

export const aciWorkloadReportSchema = z
  .object({
    api_version: z.literal('aci/1'),
    workload_keyset_digest: aciPrefixedDigestSchema,
    attestation: aciAttestationSchema,
    service_capabilities: aciServiceCapabilitiesSchema.optional(),
  })
  .strict();
export type AciWorkloadReport = z.infer<typeof aciWorkloadReportSchema>;

const aciClaimSchema = z.union([
  z.object({ status: z.literal('unknown') }).strict(),
  z
    .object({
      status: z.enum(['asserted', 'refuted']),
      source: aciClaimSourceSchema,
      reason: aciStringSchema,
    })
    .strict(),
]);

export const aciSessionClaimsSchema = z
  .object({
    tee_attested: aciClaimSchema.optional(),
    no_unattested_accelerators: aciClaimSchema.optional(),
    gpu_attested: aciClaimSchema.optional(),
    tcb_up_to_date: aciClaimSchema.optional(),
    os_known_good: aciClaimSchema.optional(),
    serving_software_known_good: aciClaimSchema.optional(),
    model_weights_provenance: aciClaimSchema.optional(),
    extra: aciLegacyBoundedJsonObjectSchema.optional(),
  })
  .catchall(aciBoundedJsonValueSchema);

/**
 * The session claim that answers a policy's required claim `name`. `no_unattested_accelerators`
 * is `gpu_attested` renamed, so either name is answered by either claim, the new one first.
 */
export function aciSessionClaim(claims: Readonly<Record<string, unknown>>, name: string): unknown {
  if (name === 'no_unattested_accelerators' || name === 'gpu_attested') {
    return claims['no_unattested_accelerators'] ?? claims['gpu_attested'];
  }
  return claims[name];
}

const aciKnownChannelBindingTypes: ReadonlySet<string> = new Set([
  'tls_spki_sha256',
  'e2ee_public_key_sha256',
]);

export function isAciKnownChannelBindingType(type: string): boolean {
  return aciKnownChannelBindingTypes.has(type);
}

const aciTlsSpkiChannelBindingSchema = z
  .object({
    type: z.literal('tls_spki_sha256'),
    origin: aciOriginSchema,
    spki_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .catchall(aciBoundedJsonValueSchema);
const aciE2eeChannelBindingSchema = z
  .object({
    type: z.literal('e2ee_public_key_sha256'),
    provider: aciStringSchema,
    key_id: identifierSchema.optional(),
    algorithm: aciE2eeAlgorithmSchema,
    public_key_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .catchall(aciBoundedJsonValueSchema);
const aciKnownChannelBindingSchema = z.union([
  aciTlsSpkiChannelBindingSchema,
  aciE2eeChannelBindingSchema,
]);
const aciUnknownChannelBindingSchema = z
  .object({
    type: aciStringSchema.refine((type) => !isAciKnownChannelBindingType(type)),
  })
  .catchall(aciBoundedJsonValueSchema);
const aciChannelBindingSchema = z.union([
  aciKnownChannelBindingSchema,
  aciUnknownChannelBindingSchema,
]);
export const aciSessionChannelBindingsSchema = z
  .array(aciChannelBindingSchema)
  .min(1)
  .max(MAX_ACI_CHANNEL_BINDINGS);
const aciEventChannelBindingsSchema = z
  .array(aciChannelBindingSchema)
  .max(MAX_ACI_CHANNEL_BINDINGS);

const aciEvidenceRefSchema = z
  .object({
    digest: aciPrefixedDigestSchema,
    data: z
      .string()
      .max(MAX_ACI_V2_EVIDENCE_DATA_LENGTH)
      .regex(/^data:[^,]{1,256};base64,[A-Za-z0-9+/=_-]*$/)
      .optional(),
  })
  .catchall(aciBoundedJsonValueSchema);

type AciBoundedJson =
  | string
  | number
  | boolean
  | null
  | AciBoundedJson[]
  | { [key: string]: AciBoundedJson };
const aciStructuredBoundedJsonObjectSchema: z.ZodType<{ [key: string]: AciBoundedJson }> =
  z.custom<{
    [key: string]: AciBoundedJson;
  }>((value) => isAciBoundedJsonObject(value), 'expected bounded JSON object');
export const aciSessionIdentitySchema = aciStructuredBoundedJsonObjectSchema;

function isAciBoundedJsonObject(value: unknown): value is { [key: string]: AciBoundedJson } {
  return validateAciBoundedJson(value, true);
}

function validateAciBoundedJson(value: unknown, requireObject: boolean): boolean {
  const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
  const seen = new WeakSet<object>();
  let nodes = 0;
  if (requireObject && !isPlainRecord(value)) return false;
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    nodes += 1;
    if (nodes > MAX_ACI_JSON_NODES || current.depth > MAX_ACI_JSON_DEPTH) return false;
    const item = current.value;
    if (item === null || typeof item === 'boolean') continue;
    if (typeof item === 'string') {
      if (!aciStringSchema.safeParse(item).success) return false;
      continue;
    }
    if (typeof item === 'number') {
      if (!Number.isSafeInteger(item)) return false;
      continue;
    }
    if (typeof item !== 'object' || seen.has(item)) return false;
    seen.add(item);
    if (Array.isArray(item)) {
      if (Object.getPrototypeOf(item) !== Array.prototype || item.length > MAX_POLICY_ITEMS)
        return false;
      for (let index = item.length - 1; index >= 0; index -= 1) {
        stack.push({ value: item[index], depth: current.depth + 1 });
      }
      continue;
    }
    if (!isPlainRecord(item)) return false;
    const entries = Object.entries(item);
    if (entries.length > MAX_POLICY_ITEMS) return false;
    for (const [key, nested] of entries) {
      if (!aciStringSchema.safeParse(key).success) return false;
      stack.push({ value: nested, depth: current.depth + 1 });
    }
  }
  return true;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const aciSessionFields = {
  api_version: z.literal('aci/1'),
  upstream_name: aciStringSchema,
  endpoint: aciOriginSchema.nullable().optional(),
  verifier_id: aciStringSchema,
  established_at: aciPositiveIntegerSchema,
  expires_at: aciPositiveIntegerSchema,
  identity: aciSessionIdentitySchema.optional(),
  channel_binding: aciSessionChannelBindingsSchema,
  claims: aciSessionClaimsSchema,
};

function refineAciSession(
  session: { established_at: number; expires_at: number; [field: string]: unknown },
  context: z.RefinementCtx,
): void {
  if (session.expires_at <= session.established_at) {
    addSortedIssue(context, ['expires_at'], 'expires_at must be later than established_at');
  }
  rejectFields(session, ['session_id'], context);
}

export const aciSessionSchema = z
  .object({ ...aciSessionFields, evidence: aciEvidenceRefSchema })
  .strict()
  .superRefine(refineAciSession);
export type AciSession = z.infer<typeof aciSessionSchema>;

/** A session whose verifier publishes no evidence; only a policy-allowlisted verifier may serve one. */
export const aciEvidenceFreeSessionSchema = z
  .object({ ...aciSessionFields, evidence: z.object({}).strict() })
  .strict()
  .superRefine(refineAciSession);
export type AciEvidenceFreeSession = z.infer<typeof aciEvidenceFreeSessionSchema>;

const aciBodyHashSchema = aciPrefixedDigestSchema;
const aciRequestReceivedEventSchema = z
  .object({ type: z.literal('request.received'), body_hash: aciBodyHashSchema })
  .catchall(aciBoundedJsonValueSchema);
const aciRequestForwardedEventSchema = z
  .object({ type: z.literal('request.forwarded'), body_hash: aciBodyHashSchema })
  .catchall(aciBoundedJsonValueSchema);
const aciResponseReturnedEventSchema = z
  .object({ type: z.literal('response.returned'), body_hash: aciBodyHashSchema })
  .catchall(aciBoundedJsonValueSchema);

const aciUpstreamVerifiedEventSchema = z
  .object({
    type: z.literal('upstream.verified'),
    upstream_name: aciStringSchema.optional(),
    provider_type: aciNullableStringSchema.optional(),
    model_id: aciModelSchema,
    url_origin: aciOriginSchema.nullable().optional(),
    verifier_id: aciStringSchema.optional(),
    result: z.enum(['verified', 'failed']),
    required: z.boolean(),
    reason: aciNullableStringSchema.optional(),
    channel_bindings: aciEventChannelBindingsSchema.optional(),
    provider_claims: aciLegacyBoundedJsonObjectSchema.nullable().optional(),
    session_id: aciSessionIdSchema.optional(),
    claims: aciSessionClaimsSchema.optional(),
  })
  .catchall(aciBoundedJsonValueSchema)
  .superRefine((event, context) => {
    if (event.result === 'verified') {
      if (event.session_id === undefined) {
        addSortedIssue(
          context,
          ['session_id'],
          'verified upstream events require a bare session id',
        );
      }
      if (event.reason !== undefined && event.reason !== null) {
        addSortedIssue(
          context,
          ['reason'],
          'verified upstream events cannot carry a failure reason',
        );
      }
    } else {
      if (event.reason === undefined || event.reason === null) {
        addSortedIssue(context, ['reason'], 'failed upstream events require a failure reason');
      }
      if (event.session_id !== undefined) {
        addSortedIssue(context, ['session_id'], 'failed upstream events cannot carry a session id');
      }
    }
  });

const aciKnownEventTypes = new Set([
  'request.received',
  'request.forwarded',
  'response.returned',
  'upstream.verified',
]);

const aciExtensionEventSchema = z
  .object({
    type: aciStringSchema.refine((type) => !aciKnownEventTypes.has(type)),
  })
  .catchall(aciBoundedJsonValueSchema);

const aciKnownReceiptEventSchema = z.union([
  aciRequestReceivedEventSchema,
  aciRequestForwardedEventSchema,
  aciResponseReturnedEventSchema,
  aciUpstreamVerifiedEventSchema,
]);
type AciKnownReceiptEvent = z.infer<typeof aciKnownReceiptEventSchema>;
const aciReceiptEventSchema = z
  .union([aciKnownReceiptEventSchema, aciExtensionEventSchema])
  .transform((event): AciKnownReceiptEvent => event as AciKnownReceiptEvent);

function isAciUpstreamVerifiedEvent(
  event: z.infer<typeof aciReceiptEventSchema>,
): event is z.infer<typeof aciUpstreamVerifiedEventSchema> {
  return event.type === 'upstream.verified';
}

export const aciReceiptSchema = z
  .object({
    api_version: z.literal('aci/1'),
    receipt_id: aciStringSchema,
    chat_id: aciNullableStringSchema.optional(),
    model: aciNullableStringSchema.optional(),
    workload_keyset_digest: aciPrefixedDigestSchema,
    endpoint: aciRouteSchema,
    method: z
      .string()
      .regex(/^[A-Z][A-Z0-9-]*$/)
      .max(16),
    served_at: aciPositiveIntegerSchema,
    event_log: z.array(aciReceiptEventSchema).min(2).max(MAX_ACI_EVENTS),
    key_id: identifierSchema,
    signature: z.string().regex(/^[0-9a-f]{128}$/),
  })
  .strict()
  .superRefine((receipt, context) => {
    const eventTypes = receipt.event_log.map((event) => event.type);
    if (eventTypes[0] !== 'request.received') {
      addSortedIssue(context, ['event_log', 0, 'type'], 'the first event must be request.received');
    }
    for (const required of ['request.received', 'response.returned']) {
      if (eventTypes.filter((type) => type === required).length !== 1) {
        addSortedIssue(
          context,
          ['event_log'],
          `receipt must contain exactly one ${required} event`,
        );
      }
    }
    const requestReceivedIndex = eventTypes.indexOf('request.received');
    const requestForwardedIndex = eventTypes.indexOf('request.forwarded');
    const responseReturnedIndex = eventTypes.indexOf('response.returned');
    const upstreamIndexes = eventTypes
      .map((type, index) => (type === 'upstream.verified' ? index : -1))
      .filter((index) => index >= 0);
    if (requestForwardedIndex >= 0 && requestForwardedIndex <= requestReceivedIndex) {
      addSortedIssue(context, ['event_log'], 'request.forwarded must follow request.received');
    }
    if (
      requestForwardedIndex >= 0 &&
      responseReturnedIndex >= 0 &&
      requestForwardedIndex >= responseReturnedIndex
    ) {
      addSortedIssue(context, ['event_log'], 'request.forwarded must precede response.returned');
    }
    for (const upstreamIndex of upstreamIndexes) {
      if (
        upstreamIndex <= requestReceivedIndex ||
        (requestForwardedIndex >= 0 && upstreamIndex <= requestForwardedIndex) ||
        upstreamIndex >= responseReturnedIndex
      ) {
        addSortedIssue(
          context,
          ['event_log', upstreamIndex],
          'upstream verification must follow request events and precede response.returned',
        );
      }
    }
    const successfulUpstream = receipt.event_log.some(
      (event) => isAciUpstreamVerifiedEvent(event) && event.result === 'verified',
    );
    const failedRequiredUpstream = receipt.event_log.some(
      (event) => isAciUpstreamVerifiedEvent(event) && event.result === 'failed' && event.required,
    );
    if (successfulUpstream && requestForwardedIndex < 0) {
      addSortedIssue(
        context,
        ['event_log'],
        'successful upstream verification requires forwarding',
      );
    }
    if (failedRequiredUpstream && requestForwardedIndex >= 0 && !successfulUpstream) {
      addSortedIssue(context, ['event_log'], 'required refusal must not carry request.forwarded');
    }
    for (const [index, event] of receipt.event_log.entries()) {
      const eventType = event.type as string;
      if (Object.prototype.hasOwnProperty.call(event, 'seq')) {
        addSortedIssue(
          context,
          ['event_log', index, 'seq'],
          'ACI/1 events do not carry sequence numbers',
        );
      }
      if (
        (eventType === 'response.returned' || eventType === 'response.received') &&
        (Object.prototype.hasOwnProperty.call(event, 'wire_hash') ||
          Object.prototype.hasOwnProperty.call(event, 'cleartext_hash'))
      ) {
        addSortedIssue(context, ['event_log', index], 'response events carry only body_hash');
      }
    }
  });
export type AciReceipt = z.infer<typeof aciReceiptSchema>;

const aciPolicyDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const aciPolicyDurationSchema = z.number().int().safe().positive().max(MAX_ACI_DURATION_SECONDS);
const aciPolicyClockSkewSchema = z
  .number()
  .int()
  .safe()
  .nonnegative()
  .max(MAX_ACI_CLOCK_SKEW_SECONDS);
const aciTcbStatusSchema = identifierSchema;
const aciDstackIdentitySchema = aciStringSchema;

// Phala's chutes upstream channel; never a gateway report key algorithm.
export const UPSTREAM_SESSION_E2EE_ALGORITHM = 'chutes-ml-kem-768' as const;

/** Whether a policy e2ee binding admits a channel from `provider`; an unscoped binding admits any, a scoped one only a listed provider. */
export function policyBindingAdmitsProvider(
  binding: { readonly providers?: readonly string[] },
  provider: string | undefined,
): boolean {
  return (
    binding.providers === undefined ||
    (provider !== undefined && binding.providers.includes(provider))
  );
}

const aciPolicyChannelBindingSchema = z.union([
  z
    .object({
      type: z.literal('tls_spki_sha256'),
      domains: z.array(aciHostnameSchema).min(1).max(MAX_POLICY_ITEMS),
    })
    .strict(),
  z
    .object({
      type: z.literal('e2ee_public_key_sha256'),
      domains: z.array(aciHostnameSchema).min(1).max(MAX_POLICY_ITEMS),
      algorithms: z
        .array(
          z.enum([
            UPSTREAM_SESSION_E2EE_ALGORITHM,
            'secp256k1-aes-256-gcm-hkdf-sha256',
            'x25519-aes-256-gcm-hkdf-sha256',
          ]),
        )
        .min(1)
        .max(MAX_POLICY_ITEMS),
      // Present only on an upstream-session binding: the session's `provider` must be listed.
      providers: z.array(identifierSchema).min(1).max(MAX_POLICY_ITEMS).optional(),
    })
    .strict()
    .superRefine((binding, context) => {
      const upstreamOnly = binding.algorithms.includes(UPSTREAM_SESSION_E2EE_ALGORITHM);
      if (upstreamOnly !== (binding.providers !== undefined)) {
        addSortedIssue(
          context,
          ['providers'],
          'an upstream-session algorithm requires providers, and only it may carry them',
        );
      }
      if (upstreamOnly && binding.algorithms.length !== 1) {
        addSortedIssue(
          context,
          ['algorithms'],
          'an upstream-session binding names its one algorithm alone',
        );
      }
    }),
]);

const aciPolicyEvidenceSchema = z
  .object({
    // Opt-in signed semantics. Omission retains the existing native-envelope profile.
    profile: z.literal('dstack-tdx-public-v1').optional(),
    teeTypes: z
      .array(z.enum(['tdx', 'sev_snp']))
      .min(1)
      .max(MAX_POLICY_ITEMS),
    quoteRootDigests: z.array(aciPolicyDigestSchema).min(1).max(MAX_POLICY_ITEMS),
    tcbStatuses: z.array(aciTcbStatusSchema).min(1).max(MAX_POLICY_ITEMS),
    runtimeMeasurements: z.array(measurementSchema).min(1).max(MAX_POLICY_ITEMS),
    runtimeRtmrs: z.array(measurementSchema).min(1).max(MAX_POLICY_ITEMS),
    runtimeIdentities: z.array(aciDstackIdentitySchema).min(1).max(MAX_POLICY_ITEMS),
    dstackAppIdentities: z.array(aciDstackIdentitySchema).min(1).max(MAX_POLICY_ITEMS),
    measuredComposeDigests: z.array(aciPrefixedDigestSchema).max(MAX_POLICY_ITEMS),
    imageDigests: z.array(aciPrefixedDigestSchema).max(MAX_POLICY_ITEMS),
    dstackKmsRoots: z.array(aciPolicyDigestSchema).min(1).max(MAX_POLICY_ITEMS),
  })
  .strict();

const aciPolicyRepositorySchema = z
  .object({
    repoUrl: aciHttpsUrlSchema,
    commits: z.array(aciCommitSchema).min(1).max(MAX_POLICY_ITEMS),
  })
  .strict();

const aciPolicyProvenanceSchema = z
  .object({
    repositories: z.array(aciPolicyRepositorySchema).max(MAX_POLICY_ITEMS),
    imageDigests: z.array(aciPrefixedDigestSchema).max(MAX_POLICY_ITEMS),
  })
  .strict();

const aciPolicyRoleModelsSchema = roleModelsSchema;

export const inferenceTrustPolicyV2Schema = z
  .object({
    version: z.literal(2),
    generation: positiveSafeIntegerSchema,
    origin: exactHttpsOriginSchema,
    route: aciRouteSchema,
    channelPolicy: z
      .object({
        acceptedBindings: z.array(aciPolicyChannelBindingSchema).min(1).max(MAX_POLICY_ITEMS),
      })
      .strict(),
    evidence: aciPolicyEvidenceSchema,
    sourceProvenance: aciPolicyProvenanceSchema,
    requiredSessionClaims: z.array(aciClaimNameSchema).min(1).max(MAX_POLICY_ITEMS),
    permittedClaimSources: z.array(aciClaimSourceSchema).min(1).max(MAX_POLICY_ITEMS),
    permittedModels: z.array(permittedModelSchema).min(1).max(MAX_POLICY_ITEMS),
    roleModels: aciPolicyRoleModelsSchema,
    maxKeysetLifetimeSeconds: aciPolicyDurationSchema,
    maxSessionLifetimeSeconds: aciPolicyDurationSchema,
    clockSkewSeconds: aciPolicyClockSkewSchema,
    evidenceFreeSessionVerifiers: z.array(aciStringSchema).min(1).max(MAX_POLICY_ITEMS).optional(),
  })
  .strict()
  .superRefine((policy, context) => {
    if (
      policy.evidenceFreeSessionVerifiers !== undefined &&
      !sortedUnique(policy.evidenceFreeSessionVerifiers)
    ) {
      addSortedIssue(
        context,
        ['evidenceFreeSessionVerifiers'],
        'evidence-free session verifiers must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.requiredSessionClaims)) {
      addSortedIssue(
        context,
        ['requiredSessionClaims'],
        'required session claims must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.permittedClaimSources)) {
      addSortedIssue(
        context,
        ['permittedClaimSources'],
        'permitted claim sources must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.teeTypes)) {
      addSortedIssue(context, ['evidence', 'teeTypes'], 'TEE types must be sorted and unique');
    }
    if (!sortedUnique(policy.evidence.quoteRootDigests)) {
      addSortedIssue(
        context,
        ['evidence', 'quoteRootDigests'],
        'quote roots must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.tcbStatuses)) {
      addSortedIssue(
        context,
        ['evidence', 'tcbStatuses'],
        'TCB statuses must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.runtimeMeasurements)) {
      addSortedIssue(
        context,
        ['evidence', 'runtimeMeasurements'],
        'runtime measurements must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.runtimeRtmrs)) {
      addSortedIssue(context, ['evidence', 'runtimeRtmrs'], 'RTMRs must be sorted and unique');
    }
    if (!sortedUnique(policy.evidence.runtimeIdentities)) {
      addSortedIssue(
        context,
        ['evidence', 'runtimeIdentities'],
        'runtime identities must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.dstackAppIdentities)) {
      addSortedIssue(
        context,
        ['evidence', 'dstackAppIdentities'],
        'dstack app identities must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.measuredComposeDigests)) {
      addSortedIssue(
        context,
        ['evidence', 'measuredComposeDigests'],
        'Compose digests must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.imageDigests)) {
      addSortedIssue(
        context,
        ['evidence', 'imageDigests'],
        'image digests must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.evidence.dstackKmsRoots)) {
      addSortedIssue(
        context,
        ['evidence', 'dstackKmsRoots'],
        'dstack KMS roots must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.sourceProvenance.repositories.map((repo) => repo.repoUrl))) {
      addSortedIssue(
        context,
        ['sourceProvenance', 'repositories'],
        'repositories must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.sourceProvenance.imageDigests)) {
      addSortedIssue(
        context,
        ['sourceProvenance', 'imageDigests'],
        'source image digests must be sorted and unique',
      );
    }
    for (const [index, repository] of policy.sourceProvenance.repositories.entries()) {
      if (!sortedUnique(repository.commits)) {
        addSortedIssue(
          context,
          ['sourceProvenance', 'repositories', index, 'commits'],
          'repository commits must be sorted and unique',
        );
      }
    }
    if (
      policy.sourceProvenance.repositories.length === 0 &&
      policy.sourceProvenance.imageDigests.length === 0
    ) {
      addSortedIssue(
        context,
        ['sourceProvenance'],
        'source provenance requires a repository or image digest',
      );
    }
    if (
      !sortedUnique(policy.permittedModels.map((model) => `${model.model}\u0000${model.revision}`))
    ) {
      addSortedIssue(context, ['permittedModels'], 'permitted models must be sorted and unique');
    }
    for (const role of inferenceModelRoleSchema.options) {
      const binding = policy.roleModels[role];
      if (
        !policy.permittedModels.some(
          (model) => model.model === binding.model && model.revision === binding.revision,
        )
      ) {
        addSortedIssue(
          context,
          ['roleModels', role],
          'role model must also be present in permittedModels',
        );
      }
    }
    for (const [index, binding] of policy.channelPolicy.acceptedBindings.entries()) {
      if (!sortedUnique(binding.domains)) {
        addSortedIssue(
          context,
          ['channelPolicy', 'acceptedBindings', index, 'domains'],
          'channel domains must be sorted and unique',
        );
      }
      if ('algorithms' in binding && !sortedUnique(binding.algorithms)) {
        addSortedIssue(
          context,
          ['channelPolicy', 'acceptedBindings', index, 'algorithms'],
          'channel algorithms must be sorted and unique',
        );
      }
      if ('providers' in binding && binding.providers && !sortedUnique(binding.providers)) {
        addSortedIssue(
          context,
          ['channelPolicy', 'acceptedBindings', index, 'providers'],
          'channel providers must be sorted and unique',
        );
      }
    }
    if (
      !sortedUnique(policy.channelPolicy.acceptedBindings.map((binding) => JSON.stringify(binding)))
    ) {
      addSortedIssue(
        context,
        ['channelPolicy', 'acceptedBindings'],
        'channel bindings must be sorted and unique',
      );
    }
  });
export type InferenceTrustPolicyV2 = z.infer<typeof inferenceTrustPolicyV2Schema>;

export const ACTIVE_INFERENCE_TRUST_POLICY_V2_CANONICAL_DOMAIN =
  'folklore.inference-trust-policy-v2-active' as const;

export interface ActiveInferenceRoleBindingV2 {
  orgId: string;
  deploymentId: string;
  tenantContextDigest: string;
  role: InferenceModelRole;
  sessionId: string;
  model: string;
  modelRevision: string;
  modelArtifactDigest: string;
  upstreamIdentityDigest: string;
  workloadKeysetDigest: string;
  channelKeyDigest: string;
  channelPins: readonly string[];
  routeIdentityDigest: string;
  requiredSessionClaims: readonly string[];
  permittedClaimSources: readonly string[];
  capabilities: {
    embeddingDimension: number | null;
    maxOutputTokens: number | null;
    temperature: number;
    structuredOutput: boolean;
  };
  establishedAt: number;
  expiresAt: number;
}

export interface ActiveInferenceTrustPolicyV2 {
  schema: 'active-inference-trust-policy-v2';
  canonicalDomain: typeof ACTIVE_INFERENCE_TRUST_POLICY_V2_CANONICAL_DOMAIN;
  version: 2;
  orgId: string;
  deploymentId: string;
  policyGeneration: number;
  activationGeneration: number;
  configurationGeneration: number;
  policyAuthorityKeyId: string;
  authorizationEnvelopeDigest: string;
  policyDigest: string;
  route: {
    origin: string;
    path: string;
    method: 'POST';
    redirectOrigins: readonly string[];
  };
  channel: {
    tlsSpkiSha256: readonly string[];
    e2eeKeyId: string;
    channelKeyDigest: string;
    exporterLabel: string;
  };
  verifier: {
    dstackSourceCommit: string;
    dstackArchiveSha256: string;
    verifierSourceCommit: string;
    verifierArchiveSha256: string;
    quoteRootDigests: readonly string[];
    acceptedTcbStatuses: readonly string[];
    runtimeIdentityDigest: string;
    workloadIdentityDigest: string;
    workloadArtifactDigest: string;
    routeIdentityDigest: string;
  };
  permittedModels: readonly {
    model: string;
    modelRevision: string;
    modelArtifactDigest: string;
  }[];
  roles: Readonly<Record<InferenceModelRole, ActiveInferenceRoleBindingV2>>;
  proof: {
    version: 'pre-forward-route-proof.v1';
    issuerWorkloadId: string;
    pinnedTrustRootDigest: string;
    proofKeysetDigest: string;
    maximumLifetimeMs: number;
  };
  minimumHighWater: {
    policyGeneration: number;
    activationGeneration: number;
    keysetEpoch: number;
    keysetDigest: string;
  };
  lifetime: {
    snapshotExpiresAt: number;
    maximumSessionLifetimeMs: number;
    maximumKeysetLifetimeMs: number;
    admissionLeaseLifetimeMs: number;
    clockSkewMs: number;
  };
  sourceProvenance: {
    protectedSourceCommit: string;
    sourceArchiveSha256: string;
    releaseId: string;
    eifDigest: string;
    pcr0: string;
    releaseProvenanceDigest: string;
  };
  rollbackFloor: {
    minimumPolicyGeneration: number;
    minimumActivationGeneration: number;
    priorPolicyDigest: string | null;
  };
}

const activePolicyModelSchema = z
  .object({
    model: providerModelSchema,
    modelRevision: identifierSchema,
    modelArtifactDigest: digestSchema,
  })
  .strict();

const activeRoleBindingSchema = z
  .object({
    orgId: identifierSchema,
    deploymentId: identifierSchema,
    tenantContextDigest: digestSchema,
    role: inferenceModelRoleSchema,
    sessionId: identifierSchema,
    model: providerModelSchema,
    modelRevision: identifierSchema,
    modelArtifactDigest: digestSchema,
    upstreamIdentityDigest: digestSchema,
    workloadKeysetDigest: digestSchema,
    channelKeyDigest: digestSchema,
    channelPins: tlsLeafPinsSchema,
    routeIdentityDigest: digestSchema,
    requiredSessionClaims: z.array(aciClaimNameSchema).min(1).max(MAX_POLICY_ITEMS),
    permittedClaimSources: z.array(aciClaimSourceSchema).min(1).max(MAX_POLICY_ITEMS),
    capabilities: z
      .object({
        embeddingDimension: z.number().int().safe().positive().max(1_000_000).nullable(),
        maxOutputTokens: z.number().int().safe().positive().max(1_000_000).nullable(),
        temperature: z.number().finite().min(0).max(2),
        structuredOutput: z.boolean(),
      })
      .strict(),
    establishedAt: positiveSafeIntegerSchema,
    expiresAt: positiveSafeIntegerSchema,
  })
  .strict()
  .superRefine((binding, context) => {
    if (binding.expiresAt <= binding.establishedAt) {
      addSortedIssue(context, ['expiresAt'], 'role binding must expire after establishment');
    }
    if (!sortedUnique(binding.channelPins)) {
      addSortedIssue(context, ['channelPins'], 'channel pins must be sorted and unique');
    }
    if (!sortedUnique(binding.requiredSessionClaims)) {
      addSortedIssue(
        context,
        ['requiredSessionClaims'],
        'required session claims must be sorted and unique',
      );
    }
    if (!sortedUnique(binding.permittedClaimSources)) {
      addSortedIssue(
        context,
        ['permittedClaimSources'],
        'permitted claim sources must be sorted and unique',
      );
    }
  });

const activeRoleBindingsSchema = z
  .object({
    embed: activeRoleBindingSchema,
    generate: activeRoleBindingSchema,
    judge: activeRoleBindingSchema,
    critique: activeRoleBindingSchema,
  })
  .strict();

export const activeInferenceTrustPolicyV2Schema = z
  .object({
    schema: z.literal('active-inference-trust-policy-v2'),
    canonicalDomain: z.literal(ACTIVE_INFERENCE_TRUST_POLICY_V2_CANONICAL_DOMAIN),
    version: z.literal(2),
    orgId: identifierSchema,
    deploymentId: identifierSchema,
    policyGeneration: positiveSafeIntegerSchema,
    activationGeneration: positiveSafeIntegerSchema,
    configurationGeneration: positiveSafeIntegerSchema,
    policyAuthorityKeyId: identifierSchema,
    authorizationEnvelopeDigest: digestSchema,
    policyDigest: digestSchema,
    route: z
      .object({
        origin: exactHttpsOriginSchema,
        path: routeSchema,
        method: z.literal('POST'),
        redirectOrigins: z.array(exactHttpsOriginSchema).max(MAX_POLICY_ITEMS),
      })
      .strict(),
    channel: z
      .object({
        tlsSpkiSha256: tlsLeafPinsSchema,
        e2eeKeyId: identifierSchema,
        channelKeyDigest: digestSchema,
        exporterLabel: identifierSchema,
      })
      .strict(),
    verifier: z
      .object({
        dstackSourceCommit: aciCommitSchema,
        dstackArchiveSha256: digestSchema,
        verifierSourceCommit: aciCommitSchema,
        verifierArchiveSha256: digestSchema,
        quoteRootDigests: z.array(digestSchema).min(1).max(MAX_POLICY_ITEMS),
        acceptedTcbStatuses: z.array(identifierSchema).min(1).max(MAX_POLICY_ITEMS),
        runtimeIdentityDigest: digestSchema,
        workloadIdentityDigest: digestSchema,
        workloadArtifactDigest: digestSchema,
        routeIdentityDigest: digestSchema,
      })
      .strict(),
    permittedModels: z.array(activePolicyModelSchema).min(1).max(MAX_POLICY_ITEMS),
    roles: activeRoleBindingsSchema,
    proof: z
      .object({
        version: z.literal('pre-forward-route-proof.v1'),
        issuerWorkloadId: identifierSchema,
        pinnedTrustRootDigest: digestSchema,
        proofKeysetDigest: digestSchema,
        maximumLifetimeMs: positiveSafeIntegerSchema,
      })
      .strict(),
    minimumHighWater: z
      .object({
        policyGeneration: positiveSafeIntegerSchema,
        activationGeneration: positiveSafeIntegerSchema,
        keysetEpoch: positiveSafeIntegerSchema,
        keysetDigest: digestSchema,
      })
      .strict(),
    lifetime: z
      .object({
        snapshotExpiresAt: positiveSafeIntegerSchema,
        maximumSessionLifetimeMs: positiveSafeIntegerSchema,
        maximumKeysetLifetimeMs: positiveSafeIntegerSchema,
        admissionLeaseLifetimeMs: positiveSafeIntegerSchema,
        clockSkewMs: z.number().int().safe().nonnegative().max(86_400_000),
      })
      .strict(),
    sourceProvenance: z
      .object({
        protectedSourceCommit: aciCommitSchema,
        sourceArchiveSha256: digestSchema,
        releaseId: identifierSchema,
        eifDigest: digestSchema,
        pcr0: measurementSchema,
        releaseProvenanceDigest: digestSchema,
      })
      .strict(),
    rollbackFloor: z
      .object({
        minimumPolicyGeneration: positiveSafeIntegerSchema,
        minimumActivationGeneration: positiveSafeIntegerSchema,
        priorPolicyDigest: digestSchema.nullable(),
      })
      .strict(),
  })
  .strict()
  .superRefine((policy, context) => {
    if (!sortedUnique(policy.route.redirectOrigins)) {
      addSortedIssue(
        context,
        ['route', 'redirectOrigins'],
        'redirect origins must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.channel.tlsSpkiSha256)) {
      addSortedIssue(context, ['channel', 'tlsSpkiSha256'], 'TLS pins must be sorted and unique');
    }
    if (!sortedUnique(policy.verifier.quoteRootDigests)) {
      addSortedIssue(
        context,
        ['verifier', 'quoteRootDigests'],
        'quote roots must be sorted and unique',
      );
    }
    if (!sortedUnique(policy.verifier.acceptedTcbStatuses)) {
      addSortedIssue(
        context,
        ['verifier', 'acceptedTcbStatuses'],
        'TCB statuses must be sorted and unique',
      );
    }
    if (
      !sortedUnique(
        policy.permittedModels.map(
          (model) => `${model.model}\u0000${model.modelRevision}\u0000${model.modelArtifactDigest}`,
        ),
      )
    ) {
      addSortedIssue(
        context,
        ['permittedModels'],
        'permitted model tuples must be sorted and unique',
      );
    }
    for (const role of inferenceModelRoleSchema.options) {
      const binding = policy.roles[role];
      if (binding.role !== role) {
        addSortedIssue(context, ['roles', role, 'role'], 'role binding key and role must match');
      }
      if (binding.orgId !== policy.orgId || binding.deploymentId !== policy.deploymentId) {
        addSortedIssue(context, ['roles', role], 'role binding must use the policy namespace');
      }
      const matchingModels = policy.permittedModels.filter(
        (model) =>
          model.model === binding.model &&
          model.modelRevision === binding.modelRevision &&
          model.modelArtifactDigest === binding.modelArtifactDigest,
      );
      if (matchingModels.length !== 1) {
        addSortedIssue(
          context,
          ['roles', role],
          'role binding must match one permitted model artifact tuple',
        );
      }
      if (binding.expiresAt > policy.lifetime.snapshotExpiresAt) {
        addSortedIssue(
          context,
          ['roles', role, 'expiresAt'],
          'role binding exceeds snapshot lifetime',
        );
      }
    }
    if (policy.minimumHighWater.policyGeneration > policy.policyGeneration) {
      addSortedIssue(
        context,
        ['minimumHighWater', 'policyGeneration'],
        'policy high-water cannot exceed the active policy generation',
      );
    }
    if (policy.minimumHighWater.activationGeneration > policy.activationGeneration) {
      addSortedIssue(
        context,
        ['minimumHighWater', 'activationGeneration'],
        'activation high-water cannot exceed the active activation generation',
      );
    }
    if (policy.rollbackFloor.minimumPolicyGeneration > policy.policyGeneration) {
      addSortedIssue(
        context,
        ['rollbackFloor', 'minimumPolicyGeneration'],
        'policy rollback floor cannot exceed the active policy generation',
      );
    }
    if (policy.rollbackFloor.minimumActivationGeneration > policy.activationGeneration) {
      addSortedIssue(
        context,
        ['rollbackFloor', 'minimumActivationGeneration'],
        'activation rollback floor cannot exceed the active activation generation',
      );
    }
    if (policy.proof.maximumLifetimeMs > policy.lifetime.maximumSessionLifetimeMs) {
      addSortedIssue(
        context,
        ['proof', 'maximumLifetimeMs'],
        'proof lifetime cannot exceed the maximum session lifetime',
      );
    }
  });

const protectedPolicyReferenceSchema = z
  .string()
  .min(1)
  .max(2_048)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/);

export interface ActivePolicyAuthorizationEnvelopeV1 {
  schema: 'active-inference-trust-policy-v2-authorization';
  orgId: string;
  deploymentId: string;
  policyDigest: string;
  protectedPolicyReference: string;
  policyGeneration: number;
  activationGeneration: number;
  configurationGeneration: number;
  keysetHighWater: { epoch: number; digest: string };
  authorityKmsKeyArn: string;
  authorityPublicKeySpkiSha256: string;
  authorityEpoch: number;
  signerPurpose: 'policy-authority';
  signerKeyId: string;
  signatureAlgorithm: 'Ed25519';
  policySignature: string;
  signature: string;
}

export interface ActivePolicyAuthorityIdentityV1 {
  readonly keyArn: string;
  readonly keyId: string;
  readonly publicKeySpkiSha256: string;
  readonly epoch: number;
}

export const activePolicyCarrierSignerIdentityV1Schema = z
  .object({
    schema: z.literal('folklore.active-policy-carrier-signer-identity.v1'),
    version: z.literal(1),
    keyArn: kmsKeyArnSchema,
    keyId: identifierSchema,
    publicKeySpkiSha256: digestSchema,
    epoch: positiveSafeIntegerSchema,
  })
  .strict();
export type ActivePolicyCarrierSignerIdentityV1 = z.infer<
  typeof activePolicyCarrierSignerIdentityV1Schema
>;

const activePolicyAuthorizationEnvelopeV1SchemaWithAuthority = z
  .object({
    schema: z.literal('active-inference-trust-policy-v2-authorization'),
    orgId: identifierSchema,
    deploymentId: identifierSchema,
    policyDigest: digestSchema,
    protectedPolicyReference: protectedPolicyReferenceSchema,
    policyGeneration: positiveSafeIntegerSchema,
    activationGeneration: positiveSafeIntegerSchema,
    configurationGeneration: positiveSafeIntegerSchema,
    keysetHighWater: z.object({ epoch: positiveSafeIntegerSchema, digest: digestSchema }).strict(),
    authorityKmsKeyArn: kmsKeyArnSchema,
    authorityPublicKeySpkiSha256: digestSchema,
    authorityEpoch: positiveSafeIntegerSchema,
    signerPurpose: z.literal('policy-authority'),
    signerKeyId: identifierSchema,
    signatureAlgorithm: z.literal('Ed25519'),
    policySignature: ed25519SignatureSchema,
    signature: ed25519SignatureSchema,
  })
  .strict();

const legacyActivePolicyAuthorizationEnvelopeV1Schema = z
  .object({
    schema: z.literal('active-inference-trust-policy-v2-authorization'),
    orgId: identifierSchema,
    deploymentId: identifierSchema,
    policyDigest: digestSchema,
    protectedPolicyReference: protectedPolicyReferenceSchema,
    policyGeneration: positiveSafeIntegerSchema,
    activationGeneration: positiveSafeIntegerSchema,
    configurationGeneration: positiveSafeIntegerSchema,
    keysetHighWater: z.object({ epoch: positiveSafeIntegerSchema, digest: digestSchema }).strict(),
    signerPurpose: z.literal('policy-authority'),
    signerKeyId: identifierSchema,
    signatureAlgorithm: z.literal('Ed25519'),
    policySignature: ed25519SignatureSchema,
    signature: ed25519SignatureSchema,
  })
  .strict();

export const activePolicyAuthorizationEnvelopeV1Schema = z.union([
  activePolicyAuthorizationEnvelopeV1SchemaWithAuthority,
  legacyActivePolicyAuthorizationEnvelopeV1Schema,
]) as unknown as z.ZodType<ActivePolicyAuthorizationEnvelopeV1>;
