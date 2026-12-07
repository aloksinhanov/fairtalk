export const INTERVENTION_ACTIONS = [
  'LISTEN',
  'CLARIFY',
  'CONNECT',
  'CHALLENGE',
  'ADVANCE',
  'CONVERGE',
] as const;

export type InterventionAction = (typeof INTERVENTION_ACTIONS)[number];
export type SpokenInterventionAction = Exclude<InterventionAction, 'LISTEN'>;

export interface ParticipantMessage {
  id?: string;
  participantId: string;
  participantName?: string;
  content: string;
  timestamp?: string;
  isTurnComplete?: boolean;
}

export interface ParticipantState {
  id: string;
  name: string;
  position: string;
  motivations: string[];
  concerns: string[];
}

export interface AssumptionItem {
  id: string;
  participantId: string;
  statement: string;
  supported: boolean;
  note?: string;
}

export interface DisagreementItem {
  id: string;
  topic: string;
  participantIds: string[];
  summary: string;
  underlyingTension?: string;
  status: 'open' | 'clarified' | 'resolved';
}

export interface RecentArgument {
  participantId: string;
  summary: string;
  turnIndex: number;
}

export interface RecentTurn {
  turnIndex: number;
  participantId: string;
  participantName: string;
  content: string;
}

export interface PastIntervention {
  turnIndex: number;
  action: SpokenInterventionAction;
  targetParticipant?: string;
  reason: string;
  spokenContribution: string;
}

export interface ConversationState {
  conversationId: string;
  topic: string;
  turnCount: number;
  participants: ParticipantState[];
  assumptions: AssumptionItem[];
  sharedInterests: string[];
  disagreements: DisagreementItem[];
  unresolvedQuestions: string[];
  recentArguments: RecentArgument[];
  recentTurns: RecentTurn[];
  previousInterventions: PastIntervention[];
}

export interface StateUpdateOutput {
  topic: string;
  participants: ParticipantState[];
  assumptions: AssumptionItem[];
  sharedInterests: string[];
  disagreements: DisagreementItem[];
  unresolvedQuestions: string[];
  newArgumentSummary: string;
}

export interface SpeakDecision {
  shouldSpeak: boolean;
  reason: string;
  confidence: number;
}

export interface ActionSelection {
  action: SpokenInterventionAction;
  reason: string;
  confidence: number;
  targetParticipant?: string;
}

export interface UtteranceGeneration {
  spokenContribution: string;
}

export interface InterventionDecision {
  shouldSpeak: boolean;
  action: InterventionAction;
  reason: string;
  confidence: number;
  targetParticipant?: string;
  spokenContribution?: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown, field: string): ValidationResult<string> {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return { ok: false, error: `${field} must be a non-empty string` };
  }
  return { ok: true, data: value.trim() };
}

function asOptionalString(value: unknown, field: string): ValidationResult<string | undefined> {
  if (value === undefined || value === null) {
    return { ok: true, data: undefined };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${field} must be a string` };
  }
  const trimmed = value.trim();
  return { ok: true, data: trimmed.length > 0 ? trimmed : undefined };
}

function asString(value: unknown, field: string): ValidationResult<string> {
  if (typeof value !== 'string') {
    return { ok: false, error: `${field} must be a string` };
  }
  return { ok: true, data: value.trim() };
}

function asStringArray(value: unknown, field: string): ValidationResult<string[]> {
  if (!Array.isArray(value)) {
    return { ok: false, error: `${field} must be an array` };
  }
  const result: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    if (typeof value[i] !== 'string') {
      return { ok: false, error: `${field}[${i}] must be a string` };
    }
    const item = value[i].trim();
    if (item.length > 0) {
      result.push(item);
    }
  }
  return { ok: true, data: result };
}

function asConfidence(value: unknown, field: string): ValidationResult<number> {
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value > 1) {
    return { ok: false, error: `${field} must be a number between 0 and 1` };
  }
  return { ok: true, data: value };
}

/**
 * Parses raw LLM text into JSON, tolerating optional markdown code fences.
 */
export function parseRawJson(raw: string): ValidationResult<unknown> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Empty JSON response' };
  }

  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return { ok: true, data: JSON.parse(candidate) };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown JSON parse error';
    return { ok: false, error: `Invalid JSON: ${message}` };
  }
}

export function validateParticipantMessage(input: unknown): ValidationResult<ParticipantMessage> {
  if (!isRecord(input)) {
    return { ok: false, error: 'ParticipantMessage must be an object' };
  }
  const participantId = asNonEmptyString(input.participantId, 'participantId');
  if (!participantId.ok) return participantId;

  const content = asString(input.content, 'content');
  if (!content.ok) return content;

  const id = asOptionalString(input.id, 'id');
  if (!id.ok) return id;

  const participantName = asOptionalString(input.participantName, 'participantName');
  if (!participantName.ok) return participantName;

  const timestamp = asOptionalString(input.timestamp, 'timestamp');
  if (!timestamp.ok) return timestamp;

  if (input.isTurnComplete !== undefined && typeof input.isTurnComplete !== 'boolean') {
    return { ok: false, error: 'isTurnComplete must be a boolean' };
  }

  return {
    ok: true,
    data: {
      id: id.data,
      participantId: participantId.data,
      participantName: participantName.data,
      content: content.data,
      timestamp: timestamp.data,
      isTurnComplete: input.isTurnComplete,
    },
  };
}

function validateParticipantState(input: unknown, index: number): ValidationResult<ParticipantState> {
  if (!isRecord(input)) {
    return { ok: false, error: `participants[${index}] must be an object` };
  }
  const id = asNonEmptyString(input.id, `participants[${index}].id`);
  if (!id.ok) return id;

  const name = asNonEmptyString(input.name, `participants[${index}].name`);
  if (!name.ok) return name;

  const position = asString(input.position, `participants[${index}].position`);
  if (!position.ok) return position;

  const motivations = asStringArray(input.motivations, `participants[${index}].motivations`);
  if (!motivations.ok) return motivations;

  const concerns = asStringArray(input.concerns, `participants[${index}].concerns`);
  if (!concerns.ok) return concerns;

  return {
    ok: true,
    data: {
      id: id.data,
      name: name.data,
      position: position.data,
      motivations: motivations.data,
      concerns: concerns.data,
    },
  };
}

function validateAssumptionItem(input: unknown, index: number): ValidationResult<AssumptionItem> {
  if (!isRecord(input)) {
    return { ok: false, error: `assumptions[${index}] must be an object` };
  }
  const id = asNonEmptyString(input.id, `assumptions[${index}].id`);
  if (!id.ok) return id;

  const participantId = asNonEmptyString(input.participantId, `assumptions[${index}].participantId`);
  if (!participantId.ok) return participantId;

  const statement = asNonEmptyString(input.statement, `assumptions[${index}].statement`);
  if (!statement.ok) return statement;

  if (typeof input.supported !== 'boolean') {
    return { ok: false, error: `assumptions[${index}].supported must be a boolean` };
  }

  const note = asOptionalString(input.note, `assumptions[${index}].note`);
  if (!note.ok) return note;

  return {
    ok: true,
    data: {
      id: id.data,
      participantId: participantId.data,
      statement: statement.data,
      supported: input.supported,
      note: note.data,
    },
  };
}

function validateDisagreementItem(input: unknown, index: number): ValidationResult<DisagreementItem> {
  if (!isRecord(input)) {
    return { ok: false, error: `disagreements[${index}] must be an object` };
  }
  const id = asNonEmptyString(input.id, `disagreements[${index}].id`);
  if (!id.ok) return id;

  const topic = asNonEmptyString(input.topic, `disagreements[${index}].topic`);
  if (!topic.ok) return topic;

  const participantIds = asStringArray(input.participantIds, `disagreements[${index}].participantIds`);
  if (!participantIds.ok) return participantIds;

  const summary = asNonEmptyString(input.summary, `disagreements[${index}].summary`);
  if (!summary.ok) return summary;

  const underlyingTension = asOptionalString(
    input.underlyingTension,
    `disagreements[${index}].underlyingTension`,
  );
  if (!underlyingTension.ok) return underlyingTension;

  if (input.status !== 'open' && input.status !== 'clarified' && input.status !== 'resolved') {
    return {
      ok: false,
      error: `disagreements[${index}].status must be 'open', 'clarified', or 'resolved'`,
    };
  }

  return {
    ok: true,
    data: {
      id: id.data,
      topic: topic.data,
      participantIds: participantIds.data,
      summary: summary.data,
      underlyingTension: underlyingTension.data,
      status: input.status,
    },
  };
}

export function validateStateUpdateOutput(input: unknown): ValidationResult<StateUpdateOutput> {
  if (!isRecord(input)) {
    return { ok: false, error: 'StateUpdateOutput must be an object' };
  }
  const topic = asNonEmptyString(input.topic, 'topic');
  if (!topic.ok) return topic;

  if (!Array.isArray(input.participants)) {
    return { ok: false, error: 'participants must be an array' };
  }
  const participants: ParticipantState[] = [];
  for (let i = 0; i < input.participants.length; i += 1) {
    const p = validateParticipantState(input.participants[i], i);
    if (!p.ok) return p;
    participants.push(p.data);
  }

  if (!Array.isArray(input.assumptions)) {
    return { ok: false, error: 'assumptions must be an array' };
  }
  const assumptions: AssumptionItem[] = [];
  for (let i = 0; i < input.assumptions.length; i += 1) {
    const a = validateAssumptionItem(input.assumptions[i], i);
    if (!a.ok) return a;
    assumptions.push(a.data);
  }

  const sharedInterests = asStringArray(input.sharedInterests, 'sharedInterests');
  if (!sharedInterests.ok) return sharedInterests;

  if (!Array.isArray(input.disagreements)) {
    return { ok: false, error: 'disagreements must be an array' };
  }
  const disagreements: DisagreementItem[] = [];
  for (let i = 0; i < input.disagreements.length; i += 1) {
    const d = validateDisagreementItem(input.disagreements[i], i);
    if (!d.ok) return d;
    disagreements.push(d.data);
  }

  const unresolvedQuestions = asStringArray(input.unresolvedQuestions, 'unresolvedQuestions');
  if (!unresolvedQuestions.ok) return unresolvedQuestions;

  const newArgumentSummary = asString(input.newArgumentSummary, 'newArgumentSummary');
  if (!newArgumentSummary.ok) return newArgumentSummary;

  return {
    ok: true,
    data: {
      topic: topic.data,
      participants,
      assumptions,
      sharedInterests: sharedInterests.data,
      disagreements,
      unresolvedQuestions: unresolvedQuestions.data,
      newArgumentSummary: newArgumentSummary.data,
    },
  };
}

export function validateConversationState(input: unknown): ValidationResult<ConversationState> {
  if (!isRecord(input)) {
    return { ok: false, error: 'ConversationState must be an object' };
  }
  const conversationId = asNonEmptyString(input.conversationId, 'conversationId');
  if (!conversationId.ok) return conversationId;

  const topic = asString(input.topic, 'topic');
  if (!topic.ok) return topic;

  if (typeof input.turnCount !== 'number' || !Number.isInteger(input.turnCount) || input.turnCount < 0) {
    return { ok: false, error: 'turnCount must be a non-negative integer' };
  }

  if (!Array.isArray(input.participants)) {
    return { ok: false, error: 'participants must be an array' };
  }
  const participants: ParticipantState[] = [];
  for (let i = 0; i < input.participants.length; i += 1) {
    const p = validateParticipantState(input.participants[i], i);
    if (!p.ok) return p;
    participants.push(p.data);
  }

  if (!Array.isArray(input.assumptions)) {
    return { ok: false, error: 'assumptions must be an array' };
  }
  const assumptions: AssumptionItem[] = [];
  for (let i = 0; i < input.assumptions.length; i += 1) {
    const a = validateAssumptionItem(input.assumptions[i], i);
    if (!a.ok) return a;
    assumptions.push(a.data);
  }

  const sharedInterests = asStringArray(input.sharedInterests, 'sharedInterests');
  if (!sharedInterests.ok) return sharedInterests;

  if (!Array.isArray(input.disagreements)) {
    return { ok: false, error: 'disagreements must be an array' };
  }
  const disagreements: DisagreementItem[] = [];
  for (let i = 0; i < input.disagreements.length; i += 1) {
    const d = validateDisagreementItem(input.disagreements[i], i);
    if (!d.ok) return d;
    disagreements.push(d.data);
  }

  const unresolvedQuestions = asStringArray(input.unresolvedQuestions, 'unresolvedQuestions');
  if (!unresolvedQuestions.ok) return unresolvedQuestions;

  if (!Array.isArray(input.recentArguments)) {
    return { ok: false, error: 'recentArguments must be an array' };
  }
  const recentArguments: RecentArgument[] = [];
  for (let i = 0; i < input.recentArguments.length; i += 1) {
    const item = input.recentArguments[i];
    if (!isRecord(item)) {
      return { ok: false, error: `recentArguments[${i}] must be an object` };
    }
    const pId = asNonEmptyString(item.participantId, `recentArguments[${i}].participantId`);
    if (!pId.ok) return pId;
    const summary = asNonEmptyString(item.summary, `recentArguments[${i}].summary`);
    if (!summary.ok) return summary;
    if (typeof item.turnIndex !== 'number' || !Number.isInteger(item.turnIndex) || item.turnIndex < 0) {
      return { ok: false, error: `recentArguments[${i}].turnIndex must be a non-negative integer` };
    }
    recentArguments.push({ participantId: pId.data, summary: summary.data, turnIndex: item.turnIndex });
  }

  if (!Array.isArray(input.recentTurns)) {
    return { ok: false, error: 'recentTurns must be an array' };
  }
  const recentTurns: RecentTurn[] = [];
  for (let i = 0; i < input.recentTurns.length; i += 1) {
    const item = input.recentTurns[i];
    if (!isRecord(item)) {
      return { ok: false, error: `recentTurns[${i}] must be an object` };
    }
    if (typeof item.turnIndex !== 'number' || !Number.isInteger(item.turnIndex) || item.turnIndex < 0) {
      return { ok: false, error: `recentTurns[${i}].turnIndex must be a non-negative integer` };
    }
    const pId = asNonEmptyString(item.participantId, `recentTurns[${i}].participantId`);
    if (!pId.ok) return pId;
    const pName = asNonEmptyString(item.participantName, `recentTurns[${i}].participantName`);
    if (!pName.ok) return pName;
    const content = asString(item.content, `recentTurns[${i}].content`);
    if (!content.ok) return content;
    recentTurns.push({
      turnIndex: item.turnIndex,
      participantId: pId.data,
      participantName: pName.data,
      content: content.data,
    });
  }

  if (!Array.isArray(input.previousInterventions)) {
    return { ok: false, error: 'previousInterventions must be an array' };
  }
  const previousInterventions: PastIntervention[] = [];
  for (let i = 0; i < input.previousInterventions.length; i += 1) {
    const item = input.previousInterventions[i];
    if (!isRecord(item)) {
      return { ok: false, error: `previousInterventions[${i}] must be an object` };
    }
    if (typeof item.turnIndex !== 'number' || !Number.isInteger(item.turnIndex) || item.turnIndex < 0) {
      return { ok: false, error: `previousInterventions[${i}].turnIndex must be a non-negative integer` };
    }
    if (
      typeof item.action !== 'string' ||
      !INTERVENTION_ACTIONS.includes(item.action as InterventionAction) ||
      item.action === 'LISTEN'
    ) {
      return { ok: false, error: `previousInterventions[${i}].action must be a spoken intervention action` };
    }
    const targetParticipant = asOptionalString(
      item.targetParticipant,
      `previousInterventions[${i}].targetParticipant`,
    );
    if (!targetParticipant.ok) return targetParticipant;
    const reason = asNonEmptyString(item.reason, `previousInterventions[${i}].reason`);
    if (!reason.ok) return reason;
    const spokenContribution = asNonEmptyString(
      item.spokenContribution,
      `previousInterventions[${i}].spokenContribution`,
    );
    if (!spokenContribution.ok) return spokenContribution;
    previousInterventions.push({
      turnIndex: item.turnIndex,
      action: item.action as SpokenInterventionAction,
      targetParticipant: targetParticipant.data,
      reason: reason.data,
      spokenContribution: spokenContribution.data,
    });
  }

  return {
    ok: true,
    data: {
      conversationId: conversationId.data,
      topic: topic.data,
      turnCount: input.turnCount,
      participants,
      assumptions,
      sharedInterests: sharedInterests.data,
      disagreements,
      unresolvedQuestions: unresolvedQuestions.data,
      recentArguments,
      recentTurns,
      previousInterventions,
    },
  };
}

export function validateSpeakDecision(input: unknown): ValidationResult<SpeakDecision> {
  if (!isRecord(input)) {
    return { ok: false, error: 'SpeakDecision must be an object' };
  }
  if (typeof input.shouldSpeak !== 'boolean') {
    return { ok: false, error: 'shouldSpeak must be a boolean' };
  }
  const reason = asNonEmptyString(input.reason, 'reason');
  if (!reason.ok) return reason;
  const confidence = asConfidence(input.confidence, 'confidence');
  if (!confidence.ok) return confidence;

  return {
    ok: true,
    data: {
      shouldSpeak: input.shouldSpeak,
      reason: reason.data,
      confidence: confidence.data,
    },
  };
}

export function validateActionSelection(input: unknown): ValidationResult<ActionSelection> {
  if (!isRecord(input)) {
    return { ok: false, error: 'ActionSelection must be an object' };
  }
  if (
    typeof input.action !== 'string' ||
    !INTERVENTION_ACTIONS.includes(input.action as InterventionAction) ||
    input.action === 'LISTEN'
  ) {
    return {
      ok: false,
      error: 'action must be one of CLARIFY, CONNECT, CHALLENGE, ADVANCE, CONVERGE',
    };
  }
  const reason = asNonEmptyString(input.reason, 'reason');
  if (!reason.ok) return reason;
  const confidence = asConfidence(input.confidence, 'confidence');
  if (!confidence.ok) return confidence;
  const targetParticipant = asOptionalString(input.targetParticipant, 'targetParticipant');
  if (!targetParticipant.ok) return targetParticipant;

  return {
    ok: true,
    data: {
      action: input.action as SpokenInterventionAction,
      reason: reason.data,
      confidence: confidence.data,
      targetParticipant: targetParticipant.data,
    },
  };
}

export function validateUtteranceGeneration(input: unknown): ValidationResult<UtteranceGeneration> {
  if (!isRecord(input)) {
    return { ok: false, error: 'UtteranceGeneration must be an object' };
  }
  const spokenContribution = asNonEmptyString(input.spokenContribution, 'spokenContribution');
  if (!spokenContribution.ok) return spokenContribution;

  return {
    ok: true,
    data: {
      spokenContribution: spokenContribution.data,
    },
  };
}

export function validateInterventionDecision(input: unknown): ValidationResult<InterventionDecision> {
  if (!isRecord(input)) {
    return { ok: false, error: 'InterventionDecision must be an object' };
  }
  if (typeof input.shouldSpeak !== 'boolean') {
    return { ok: false, error: 'shouldSpeak must be a boolean' };
  }
  if (
    typeof input.action !== 'string' ||
    !INTERVENTION_ACTIONS.includes(input.action as InterventionAction)
  ) {
    return { ok: false, error: 'action must be a valid InterventionAction' };
  }
  const reason = asNonEmptyString(input.reason, 'reason');
  if (!reason.ok) return reason;
  const confidence = asConfidence(input.confidence, 'confidence');
  if (!confidence.ok) return confidence;
  const targetParticipant = asOptionalString(input.targetParticipant, 'targetParticipant');
  if (!targetParticipant.ok) return targetParticipant;
  const spokenContribution = asOptionalString(input.spokenContribution, 'spokenContribution');
  if (!spokenContribution.ok) return spokenContribution;

  if (input.action === 'LISTEN') {
    if (input.shouldSpeak) {
      return { ok: false, error: 'LISTEN decision cannot have shouldSpeak=true' };
    }
    if (spokenContribution.data !== undefined) {
      return { ok: false, error: 'LISTEN decision must not include spokenContribution' };
    }
  } else {
    if (!input.shouldSpeak) {
      return { ok: false, error: `${input.action} decision must have shouldSpeak=true` };
    }
    if (spokenContribution.data === undefined) {
      return { ok: false, error: `${input.action} decision must include spokenContribution` };
    }
  }

  return {
    ok: true,
    data: {
      shouldSpeak: input.shouldSpeak,
      action: input.action as InterventionAction,
      reason: reason.data,
      confidence: confidence.data,
      targetParticipant: targetParticipant.data,
      spokenContribution: spokenContribution.data,
    },
  };
}

export function parseAndValidate<T>(
  raw: string,
  validator: (value: unknown) => ValidationResult<T>,
): ValidationResult<T> {
  const parsed = parseRawJson(raw);
  if (!parsed.ok) {
    return parsed;
  }
  return validator(parsed.data);
}
