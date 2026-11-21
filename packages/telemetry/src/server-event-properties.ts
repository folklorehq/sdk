// SPDX-License-Identifier: Apache-2.0
import {
  DURATION_BUCKETS,
  REQUEST_METHODS,
  isHttpStatus,
  isRouteTemplateShape,
} from '@folklore/core';
import { isErrorReport } from '@folklore/errors';
import {
  AGENT_ACCESS_TELEMETRY_AGENTS,
  AGENT_ACCESS_TELEMETRY_ASSURANCES,
  AGENT_ACCESS_TELEMETRY_CONFIG_CODES,
  AGENT_ACCESS_TELEMETRY_MODES,
  AGENT_ACCESS_TELEMETRY_OAUTH_ERRORS,
  AGENT_ACCESS_TELEMETRY_REFRESH_LAGS,
  AGENT_ACCESS_TELEMETRY_REFUSALS,
  AGENT_ACCESS_TELEMETRY_REVOCATIONS,
  AGENT_ACCESS_TELEMETRY_SENSITIVITIES,
  AGENT_ACCESS_TELEMETRY_WRITE_DENIALS,
  AUDIENCE_ADMIN_TELEMETRY_REFUSALS,
  AUDIENCE_MEMBERSHIP_BUSY_READERS,
  AUDIENCE_MEMBERSHIP_TELEMETRY_READERS,
  BROWSER_CLIENT_ERROR_ORIGINS,
  BROWSER_SOURCE_CONNECT_FAILURES,
  WIKI_CITE_PICKER_ORIGINS,
  WIKI_CITE_PICKER_STEPS,
  WIKI_LINK_PICKER_STEPS,
  WIKI_LINK_PICKER_TARGETS,
  WIKI_DRAFT_DISCARD_STEPS,
  WIKI_PAGE_READERS_STEPS,
  WIKI_PAGE_CREATE_ORIGINS,
  WIKI_PAGE_CREATE_STEPS,
  CLIENT_ERROR_NAMES,
  DECISION_TELEMETRY_MODES,
  DECISION_TELEMETRY_SITES,
  FIRSTPARTY_REFUSAL_CODES,
  FREE_PLAN_TELEMETRY_LIMITS,
  FREE_PLAN_TELEMETRY_REFUSALS,
  FIRSTPARTY_RECONNECT_TELEMETRY_REASONS,
  FIRSTPARTY_SLOT_TELEMETRY_PATTERN,
  IDENTITY_LINK_TELEMETRY_KINDS,
  ONBOARDING_STEPS,
  ONBOARDING_WORKSPACE_PLACEMENTS,
  PERSONAL_SOURCE_CONNECT_TELEMETRY_FAILURES,
  PLAN_TELEMETRY_TIERS,
  PERSONAL_SOURCE_MODE_TELEMETRY_FAILURES,
  PERSONAL_SOURCE_TELEMETRY_KINDS,
  PERSONAL_SOURCE_TELEMETRY_MODES,
  ROUTE_VIEW_SURFACES,
  WIKI_TOOLBAR_ACTIONS,
  isBrowserSourceKind,
  type ServerTelemetryEventName,
} from './events.js';

type PropertyValidator = (value: unknown) => boolean;
type EventPropertiesValidator = (properties: Record<string, unknown>) => boolean;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Theme ids come from deriveOrgScopedId, which sets no RFC version or variant bits; kept local like UUID_PATTERN so this boundary file stays self-contained.
const THEME_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// ACI's non-UUID fixture form has a fixed prefix and digits only, so it cannot encode prose.
const ACI_SESSION_ID_PATTERN = /^sess-[0-9]{1,20}$/;
const DECISION_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const SOURCE_KINDS = new Set([
  'github',
  'code',
  'slack',
  'linear',
  'notion',
  'intercom',
  'jira',
  'zoom',
  'meeting',
  'confluence',
  'google_drive',
  'microsoft365',
  'email',
  'gmail',
  'microsoft365_mail',
  'google_calendar',
  'microsoft365_calendar',
  'figma',
  'clickup',
  'msteams',
  'sharepoint',
  'azure_devops',
  'firstparty',
]);
const INFERENCE_MODELS = new Set([
  'moonshotai/kimi-k3',
  'moonshotai/kimi-k2.6',
  'z-ai/glm-5.3',
  'z-ai/glm-5.2',
  'z-ai/glm-5.1',
  'qwen/qwen3-32b',
  'qwen/qwen3-embedding-8b',
  'nomic-embed-text',
  'qwen2.5:7b',
]);
const BROWSER_PAGE_PATTERN = /^(?:\/[a-z]{0,30}|not_found)$/;
const BROWSER_CTA_PATTERN = /^[a-z][a-z_]{0,39}$/;
const REJECTED_MODELS = new Set([
  'deepseek-v4-pro',
  'moonshot/kimi-k3',
  'qwen/qwen3-14b',
  'qwen/qwen3-max',
]);
const ERROR_REPORT_TYPES = new Set([
  'validation_error',
  'not_found',
  'forbidden',
  'conflict',
  'rate_limit',
  'external_service_error',
  'service_unavailable',
  'encryption_context_mismatch',
  'configuration_error',
  'internal_error',
]);
const ATTESTATION_REASONS = new Set([
  'response carried no receipt id',
  'receipt workload_id does not match pinned attestation',
  'receipt keyset digest does not match pinned attestation',
  'receipt has no upstream.verified event',
  'upstream verification was not required',
  'verified upstream event carried no session id',
  'receipt is unsigned',
  'receipt signature did not match any attested signing key',
  'attestation fetch failed',
  'receipt fetch failed',
  'attestation response had an unexpected shape',
  'receipt response had an unexpected shape',
]);
// Only a fixed fetch label plus a three-digit HTTP status may vary, so the value cannot carry prose.
const ATTESTATION_HTTP_REASON_PATTERN = /^(?:attestation|receipt) fetch returned [1-5][0-9]{2}$/;
const UPSTREAM_RESULT_REASONS = new Set([
  'upstream not verified (result=failed)',
  'upstream not verified (result=unverified)',
  'upstream not verified (result=rejected)',
  'upstream not verified (result=error)',
  'upstream not verified (result=unknown)',
  'upstream not verified (result=undefined)',
  'upstream not verified (result=null)',
]);

const uuid: PropertyValidator = (value) => typeof value === 'string' && UUID_PATTERN.test(value);
const themeId: PropertyValidator = (value) =>
  typeof value === 'string' && THEME_ID_PATTERN.test(value);
const sessionId: PropertyValidator = (value) =>
  typeof value === 'string' && (UUID_PATTERN.test(value) || ACI_SESSION_ID_PATTERN.test(value));
const bool: PropertyValidator = (value) => typeof value === 'boolean';
const count: PropertyValidator = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const oneOf =
  (values: ReadonlySet<string>): PropertyValidator =>
  (value) =>
    typeof value === 'string' && values.has(value);
const literal = (...values: readonly string[]): PropertyValidator => oneOf(new Set(values));
const matches =
  (pattern: RegExp): PropertyValidator =>
  (value) =>
    typeof value === 'string' && pattern.test(value);
const schemaVersion1: PropertyValidator = (value) => value === 1;
const httpStatus: PropertyValidator = isHttpStatus;
const browserSourceKind: PropertyValidator = (value) =>
  typeof value === 'string' && isBrowserSourceKind(value);
const sourceKind = oneOf(SOURCE_KINDS);
const firstpartySlot = matches(FIRSTPARTY_SLOT_TELEMETRY_PATTERN);
const personalSourceKind = oneOf(new Set<string>(PERSONAL_SOURCE_TELEMETRY_KINDS));
const identityLinkKind = oneOf(new Set<string>(IDENTITY_LINK_TELEMETRY_KINDS));
const model = oneOf(INFERENCE_MODELS);
const rejectedModel = oneOf(REJECTED_MODELS);

function propertyContract(
  required: Readonly<Record<string, PropertyValidator>>,
  optional: Readonly<Record<string, PropertyValidator>> = {},
): EventPropertiesValidator {
  const allowed = new Set([...Object.keys(required), ...Object.keys(optional)]);
  return (properties) => {
    const keys = Object.keys(properties);
    return (
      keys.every((key) => allowed.has(key)) &&
      Object.entries(required).every(
        ([key, validate]) => key in properties && validate(properties[key]),
      ) &&
      Object.entries(optional).every(
        ([key, validate]) => !(key in properties) || validate(properties[key]),
      )
    );
  };
}

const orgId = { orgId: uuid };
const orgOnly = propertyContract(orgId);
const richBlockCountFields = {
  diagramSeen: count,
  diagramEmitted: count,
  diagramDropped: count,
  graphSeen: count,
  graphEmitted: count,
  graphDropped: count,
  graphRepaired: count,
  chartSeen: count,
  chartEmitted: count,
  chartDropped: count,
  chartRepaired: count,
  codeSeen: count,
  codeEmitted: count,
  codeDropped: count,
  embedSeen: count,
  embedEmitted: count,
  embedDropped: count,
  canvasSeen: count,
  canvasEmitted: count,
  canvasDropped: count,
};

const synthesizedContract = propertyContract({
  ...orgId,
  themeId,
  audiences: count,
  withdrawnAudiences: count,
});

const SERVER_TELEMETRY_PROPERTY_VALIDATORS = {
  'org.created': propertyContract(
    { orgId: uuid, plan: literal('trial', 'beta', 'growth', 'business', 'enterprise') },
    {
      planTier: literal(...PLAN_TELEMETRY_TIERS),
      region: literal('us-east-1'),
      tier: literal('dev', 'staging', 'startup', 'growth', 'enterprise', 'shared', 'dedicated'),
      processingTier: literal('shared', 'dedicated'),
    },
  ),
  'org.recovery_key_set': propertyContract({ ...orgId, rotated: bool }),
  'co_processing_consent.recorded': propertyContract({
    ...orgId,
    tier: literal('shared'),
    disclosureVersion: literal('2026-07-13'),
  }),
  'marketing_opt_in.record_failed': propertyContract({}),
  'source.connected': propertyContract({ ...orgId, sourceKind, hasRefreshToken: bool }),
  'source.scope_changed': propertyContract({
    ...orgId,
    sourceKind,
    mode: literal('all', 'selected'),
    addedCount: count,
    removedCount: count,
  }),
  'source.scope_change_failed': propertyContract({
    ...orgId,
    sourceKind,
    reason: literal('conflict', 'invalid', 'unavailable'),
  }),
  'team_owner_suggestion.decided': propertyContract({
    ...orgId,
    themeId,
    teamId: uuid,
    decision: literal('confirmed', 'dismissed'),
  }),
  'team_owner_suggestion.decide_failed': propertyContract({
    ...orgId,
    reason: literal('changed', 'forbidden', 'widens_own_read'),
  }),
  'source.sync_paused': propertyContract({ ...orgId, sourceKind }),
  'source.sync_resumed': propertyContract({ ...orgId, sourceKind }),
  'source.sync_pause_failed': propertyContract({
    ...orgId,
    sourceKind,
    reason: literal('conflict', 'unavailable'),
  }),
  'source.personal_mode_changed': propertyContract({
    ...orgId,
    sourceKind: personalSourceKind,
    mode: literal(...PERSONAL_SOURCE_TELEMETRY_MODES),
  }),
  'source.personal_mode_change_failed': propertyContract({
    ...orgId,
    sourceKind: personalSourceKind,
    reason: literal(...PERSONAL_SOURCE_MODE_TELEMETRY_FAILURES),
  }),
  'source.personal_connected': propertyContract({ ...orgId, sourceKind: personalSourceKind }),
  'source.personal_connect_failed': propertyContract({
    ...orgId,
    sourceKind: personalSourceKind,
    reason: literal(...PERSONAL_SOURCE_CONNECT_TELEMETRY_FAILURES),
  }),
  'source.personal_disconnected': propertyContract({ ...orgId, sourceKind: personalSourceKind }),
  'identity.unlinked': propertyContract({ ...orgId, sourceKind: identityLinkKind }),
  'source.routing_conflict': propertyContract({
    ...orgId,
    sourceKind,
    rejectedBy: literal(
      'postgres_upsert',
      'postgres_upsert_failed',
      'routing_reconciliation_failed',
    ),
  }),
  'agent_access.policy_changed': propertyContract({
    ...orgId,
    mode: literal(...AGENT_ACCESS_TELEMETRY_MODES),
    maxSensitivity: literal(...AGENT_ACCESS_TELEMETRY_SENSITIVITIES),
    widening: bool,
  }),
  'agent_access.policy_write_refused': propertyContract({
    ...orgId,
    reason: literal(...AGENT_ACCESS_TELEMETRY_WRITE_DENIALS),
  }),
  'agent_access.config_invalid': propertyContract({
    code: literal(...AGENT_ACCESS_TELEMETRY_CONFIG_CODES),
  }),
  'agent_access.consent_decided': propertyContract({
    ...orgId,
    agent: literal(...AGENT_ACCESS_TELEMETRY_AGENTS),
    decision: literal('allow', 'deny'),
    redirectAssurance: literal(...AGENT_ACCESS_TELEMETRY_ASSURANCES),
  }),
  'agent_access.authorization_refused': propertyContract({
    reason: literal(...AGENT_ACCESS_TELEMETRY_REFUSALS),
    phase: literal('consent', 'token'),
  }),
  'agent_access.connection_created': propertyContract({
    ...orgId,
    agent: literal(...AGENT_ACCESS_TELEMETRY_AGENTS),
    scopeCount: count,
  }),
  'agent_access.token_issued': propertyContract({
    ...orgId,
    agent: literal(...AGENT_ACCESS_TELEMETRY_AGENTS),
    grantType: literal('authorization_code', 'refresh_token'),
  }),
  'agent_access.connections_revoked': propertyContract({
    ...orgId,
    reason: literal(...AGENT_ACCESS_TELEMETRY_REVOCATIONS),
    count,
  }),
  'agent_access.oauth_error': propertyContract({
    phase: literal('authorization', 'token', 'revocation', 'server'),
    errorCode: literal(...AGENT_ACCESS_TELEMETRY_OAUTH_ERRORS),
  }),
  'agent_access.refresh_duplicate': propertyContract({
    outcome: literal('graced', 'revoked'),
    lagBucket: literal(...AGENT_ACCESS_TELEMETRY_REFRESH_LAGS),
  }),
  'agent_access.sweep_run': propertyContract({
    outcome: literal('completed', 'failed'),
    deleted: count,
    reconciled: count,
    destroyed: count,
    durationMs: count,
  }),
  'firstparty_connector.draft_saved': propertyContract({ slot: firstpartySlot, revision: count }),
  'firstparty_connector.published': propertyContract(
    { slot: firstpartySlot, revision: count },
    { reconnectReason: literal(...FIRSTPARTY_RECONNECT_TELEMETRY_REASONS) },
  ),
  'firstparty_connector.unpublished': propertyContract({ slot: firstpartySlot }),
  'firstparty_connector.created': propertyContract({ slot: firstpartySlot }),
  'firstparty_connector.availability_changed': propertyContract({
    slot: firstpartySlot,
    available: bool,
  }),
  'firstparty_connector.refused': propertyContract({
    slot: firstpartySlot,
    code: literal(...FIRSTPARTY_REFUSAL_CODES),
  }),
  'member.invited': propertyContract({
    ...orgId,
    role: literal('admin', 'member', 'custom'),
    count,
  }),
  'member.invites_revoked': propertyContract({
    ...orgId,
    count,
    cause: literal(
      'member_suspended',
      'invite_permission_removed',
      'inviter_no_longer_permitted',
      'inviter_cannot_readmit',
    ),
  }),
  'team.created': propertyContract({
    ...orgId,
    visibility: literal('own', 'company', 'all'),
    hasDepartment: bool,
    hasLead: bool,
  }),
  'department.created': propertyContract({ ...orgId }),
  'audience.created': propertyContract({
    ...orgId,
    maxSensitivity: literal(...AGENT_ACCESS_TELEMETRY_SENSITIVITIES),
  }),
  'audience.updated': propertyContract({
    ...orgId,
    renamed: bool,
    ceilingChange: literal('raised', 'lowered', 'unchanged'),
  }),
  'audience.membership_changed': propertyContract({
    ...orgId,
    change: literal('added', 'removed'),
  }),
  'audience.membership_timeout': propertyContract({
    reader: literal(...AUDIENCE_MEMBERSHIP_TELEMETRY_READERS),
    count,
  }),
  'audience.membership_busy': propertyContract({
    ...orgId,
    reader: literal(...AUDIENCE_MEMBERSHIP_BUSY_READERS),
  }),
  'audience.change_refused': propertyContract({
    ...orgId,
    action: literal('create', 'update', 'add_member', 'remove_member', 'save_rules'),
    reason: literal(...AUDIENCE_ADMIN_TELEMETRY_REFUSALS),
  }),
  'audience.rules_saved': propertyContract({
    ...orgId,
    includeLines: count,
    exceptLines: count,
    emailDomainConditions: count,
    personConditions: count,
    inAudienceConditions: count,
    negatedConditions: count,
  }),
  'beta_invite.created': propertyContract({}),
  'beta_invite.accepted': propertyContract({ betaInviteId: uuid }),
  'directory.imported': propertyContract({
    ...orgId,
    provider: literal('merge'),
    peopleCount: count,
    groupCount: count,
  }),
  'plan.free_limit_reached': propertyContract({
    ...orgId,
    limit: literal(...FREE_PLAN_TELEMETRY_LIMITS),
  }),
  'plan.free_refused': propertyContract(
    { reason: literal(...FREE_PLAN_TELEMETRY_REFUSALS) },
    orgId,
  ),
  'plan.changed': propertyContract({
    ...orgId,
    from: literal(...PLAN_TELEMETRY_TIERS),
    to: literal(...PLAN_TELEMETRY_TIERS),
  }),
  'plan.upgrade_requested': orgOnly,
  'subscription.created': propertyContract({
    ...orgId,
    status: literal('trialing', 'active', 'past_due', 'canceled', 'suspended'),
  }),
  'subscription.status_changed': propertyContract({
    ...orgId,
    status: literal('trialing', 'active', 'past_due', 'canceled', 'suspended'),
  }),
  'subscription.seats_changed': propertyContract({ ...orgId, seats: count }),
  'wiki.viewed': propertyContract({
    ...orgId,
    audience: (value) => value === 'all-members' || uuid(value),
    blockCount: count,
  }),
  'wiki.blocks_stale': propertyContract({ ...orgId, count }),
  'review.actioned': propertyContract({ ...orgId, action: literal('assign', 'remove') }),
  'review.snippets_degraded': orgOnly,
  'fact.ingested': propertyContract({ ...orgId, sourceKind }),
  'fact.scored': propertyContract({
    ...orgId,
    confidence: literal('high', 'medium', 'low', 'override'),
    hnswExpanded: bool,
  }),
  'fact.promoted': propertyContract({ ...orgId, containerId: uuid }),
  'association.drain.run': propertyContract({ count, durationMs: count }),
  'association.judged': propertyContract({
    ...orgId,
    assigned: count,
    removed: count,
    recorded: count,
  }),
  'decision.site_run': propertyContract(
    {
      ...orgId,
      site: literal(...DECISION_TELEMETRY_SITES),
      mode: literal(...DECISION_TELEMETRY_MODES),
      model: matches(DECISION_MODEL_PATTERN),
      calls: count,
      failed: count,
      late: count,
      fellBack: count,
      abstained: count,
      agreed: count,
      disagreed: count,
      jevFlagged: count,
      todayFlagged: count,
    },
    { unaudited: count },
  ),
  'theme.resolved': propertyContract({ ...orgId, fallback: bool }),
  'theme.inference': propertyContract({ ...orgId, fallback: bool }),
  'theme.graph_edge_failed': propertyContract({
    ...orgId,
    kind: literal(
      'container_grouping',
      'fact_theme',
      'theme_related',
      'aggregate_node',
      'theme_parent',
    ),
  }),
  'theme.merged': propertyContract({ ...orgId, trigger: literal('auto', 'approved') }),
  'theme.merge_reviewed': propertyContract({
    ...orgId,
    action: literal('approve', 'reject'),
  }),
  'theme.merge_graph_failed': orgOnly,
  'theme.merge_reconcile_failed': orgOnly,
  'theme.merge_reconcile_unresolved': orgOnly,
  'inference.embed': propertyContract({ model, latencyMs: count }),
  'inference.generate': propertyContract(
    { model, latencyMs: count },
    { inputTokens: count, outputTokens: count },
  ),
  'inference.receipt_verified': propertyContract({ sessionId }),
  'directory.team_projection_failed': propertyContract({}),
  'directory.response_rejected': propertyContract({}),
  'directory.nudge_raised': propertyContract({
    ...orgId,
    cause: literal(
      'permissions_changed',
      'member_suspended',
      'member_admitted',
      'member_readmitted',
      'account_deleted',
    ),
  }),
  'directory.nudge_delivered': propertyContract({ ...orgId, latencySeconds: count }),
  'directory.nudge_overdue': propertyContract({
    ...orgId,
    reason: literal('pulled_not_delivered', 'pulls_stopped'),
  }),
  'enclave.event_loop_delay': propertyContract({
    loopDelayP50Ms: count,
    loopDelayP99Ms: count,
    loopDelayMaxMs: count,
    loopSamples: count,
    seconds: count,
  }),
  'enclave.mcp_calls': propertyContract({
    windowSeconds: count,
    askAnswered: count,
    askAbstained: count,
    searchReturned: count,
    readPageReturned: count,
    unauthorized: count,
    forbidden: count,
    invalid: count,
    rateLimited: count,
    unavailable: count,
    failed: count,
    projectionFailed: count,
  }),
  'enclave.team_only_gate': propertyContract({
    ...orgId,
    orphanOwnerPages: count,
    memberlessOwnTeamPages: count,
    projectedOpenTeams: count,
    projectedOwnTeams: count,
    ownTeamPages: count,
    retiredTeamPages: count,
    rosterConfirmedAge: literal('never', 'under_1d', 'under_7d', 'over_7d'),
    teamCountsMatch: bool,
    clean: bool,
  }),
  'agent_access.projection_truncated': propertyContract({ count }),
  'inference.model_rejected': propertyContract({ model: rejectedModel }),
  'inference.attestation_failed': propertyContract({
    reason: (value) =>
      typeof value === 'string' &&
      (ATTESTATION_REASONS.has(value) ||
        UPSTREAM_RESULT_REASONS.has(value) ||
        ATTESTATION_HTTP_REASON_PATTERN.test(value)),
  }),
  'inference.error': propertyContract({
    model,
    errorType: literal('embed_failed', 'generate_failed', 'structured_failed'),
  }),
  'inference.receipt_verification_staged_off': propertyContract({
    mode: literal('commissioning', 'non_production'),
  }),
  'wiki.synthesized': (properties) =>
    synthesizedContract(properties) &&
    (properties.withdrawnAudiences as number) <= (properties.audiences as number),
  'wiki.first_page.ready': propertyContract({ ...orgId, secondsSinceFirstPull: count }),
  'wiki.rich_blocks.synthesized': propertyContract({
    ...orgId,
    themeId,
    ...richBlockCountFields,
  }),
  'wiki.critique.completed': (properties) => {
    const base = propertyContract(
      {
        ...orgId,
        outcome: literal('issues_found', 'revision_failed', 'clean', 'failed'),
        issueCount: count,
        visualIssueCount: count,
        coverageOutcome: literal('clean', 'blocks_added', 'failed', 'skipped'),
      },
      { themeId, teamId: uuid },
    );
    return base(properties) && 'themeId' in properties !== 'teamId' in properties;
  },
  'wiki.link_preview': propertyContract({
    ...orgId,
    outcome: literal('preview', 'empty'),
    latencyMs: count,
  }),
  'wiki.ready_sweep': propertyContract({ ...orgId, enqueued: count, expired: count }),
  'notification.sent': propertyContract({ ...orgId, channel: literal('email', 'slack') }),
  'notification.send_failed': propertyContract({
    ...orgId,
    channel: literal('email', 'slack'),
    errorType: literal('timeout', 'provider_error', 'network_error', 'unknown'),
  }),
  'worker.error': propertyContract(
    {
      component: literal('agent', 'api', 'control-plane-server', 'http', 'unknown', 'worker'),
      errorType: oneOf(ERROR_REPORT_TYPES),
    },
    { orgId: uuid },
  ),
  'deployment.checkin': propertyContract({
    deploymentId: uuid,
    seatCount: count,
    queueDepth: count,
    linkedAccountCount: count,
  }),
  'org.usage': propertyContract({
    deploymentId: uuid,
    ...orgId,
    factCount: count,
    internalIdentityCount: count,
    hnswElements: count,
    themeCount: count,
    resynthesizedRecent: count,
    factsRecent: count,
    activeSourceCount: count,
  }),
  'tenant.data_deleted': propertyContract({
    deploymentId: uuid,
    ...orgId,
    objectsDeleted: count,
    kmsShredScheduled: bool,
  }),
  'workspace.deleted': propertyContract({ ...orgId, deploymentsDeleted: count }),
  'account.deleted': propertyContract({
    accountId: uuid,
    workspacesDeleted: count,
    platformTenantsRetained: count,
    tombstoned: bool,
  }),
  'error.captured': isErrorReport,
  'api.request': propertyContract({
    method: literal(...REQUEST_METHODS),
    routeTemplate: isRouteTemplateShape,
    statusCode: httpStatus,
    durationBucket: literal(...DURATION_BUCKETS),
  }),
  'source.connect_started': propertyContract({
    eventSchemaVersion: schemaVersion1,
    sourceKind: browserSourceKind,
  }),
  'source.connect_failed': propertyContract({
    eventSchemaVersion: schemaVersion1,
    sourceKind: browserSourceKind,
    reason: oneOf(BROWSER_SOURCE_CONNECT_FAILURES),
  }),
  'source.settings_viewed': propertyContract({
    eventSchemaVersion: schemaVersion1,
    sourceKind: browserSourceKind,
  }),
  'wiki.cite_picker': propertyContract({
    eventSchemaVersion: schemaVersion1,
    step: oneOf(WIKI_CITE_PICKER_STEPS),
    origin: oneOf(WIKI_CITE_PICKER_ORIGINS),
  }),
  'wiki.link_picker': propertyContract({
    eventSchemaVersion: schemaVersion1,
    step: oneOf(WIKI_LINK_PICKER_STEPS),
    target: oneOf(WIKI_LINK_PICKER_TARGETS),
  }),
  'wiki.page_create': propertyContract({
    eventSchemaVersion: schemaVersion1,
    step: oneOf(WIKI_PAGE_CREATE_STEPS),
    origin: oneOf(WIKI_PAGE_CREATE_ORIGINS),
  }),
  'wiki.draft_discard': propertyContract({
    eventSchemaVersion: schemaVersion1,
    step: oneOf(WIKI_DRAFT_DISCARD_STEPS),
  }),
  'wiki.page_readers': propertyContract({
    eventSchemaVersion: schemaVersion1,
    step: oneOf(WIKI_PAGE_READERS_STEPS),
  }),
  sign_in_completed: propertyContract({}),
  client_error: propertyContract({
    origin: oneOf(BROWSER_CLIENT_ERROR_ORIGINS),
    errorName: literal(...CLIENT_ERROR_NAMES),
  }),
  page_viewed: propertyContract({
    eventSchemaVersion: schemaVersion1,
    page: matches(BROWSER_PAGE_PATTERN),
  }),
  cta_clicked: propertyContract({
    eventSchemaVersion: schemaVersion1,
    cta: matches(BROWSER_CTA_PATTERN),
    page: matches(BROWSER_PAGE_PATTERN),
  }),
  route_viewed: propertyContract({
    eventSchemaVersion: schemaVersion1,
    surface: literal(...ROUTE_VIEW_SURFACES),
    routeTemplate: isRouteTemplateShape,
  }),
  onboarding_step_viewed: propertyContract({
    eventSchemaVersion: schemaVersion1,
    step: literal(...ONBOARDING_STEPS),
  }),
  onboarding_workspace_opened: propertyContract({
    eventSchemaVersion: schemaVersion1,
    placement: literal(...ONBOARDING_WORKSPACE_PLACEMENTS),
  }),
  'wiki.toolbar_action': propertyContract({
    eventSchemaVersion: schemaVersion1,
    action: literal(...WIKI_TOOLBAR_ACTIONS),
  }),
} satisfies Record<ServerTelemetryEventName, EventPropertiesValidator>;

export function areServerTelemetryPropertiesValid(
  event: ServerTelemetryEventName,
  properties: Record<string, unknown>,
): boolean {
  try {
    return SERVER_TELEMETRY_PROPERTY_VALIDATORS[event](properties);
  } catch {
    return false;
  }
}
