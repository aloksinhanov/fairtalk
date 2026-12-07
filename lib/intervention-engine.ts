import { recordIntervention, updateConversationState } from './conversation-state.ts';
import type { LLMClient } from './llm-provider.ts';
import {
  buildGenerateUtterancePrompt,
  buildSelectActionPrompt,
  buildShouldSpeakPrompt,
} from './prompts.ts';
import {
  parseAndValidate,
  validateActionSelection,
  validateInterventionDecision,
  validateSpeakDecision,
  validateUtteranceGeneration,
  type ConversationState,
  type InterventionDecision,
  type ParticipantMessage,
  type PastIntervention,
  type SpokenInterventionAction,
} from './schemas.ts';

export interface EvaluateInterventionOptions {
  llm: LLMClient;
  latestMessage?: ParticipantMessage;
  minConfidence?: number;
}

export interface InterventionDiagnostics {
  stagesRun: Array<'should_speak' | 'select_action' | 'generate_utterance'>;
  degraded: boolean;
  suppressedRepetition: boolean;
  errors: string[];
}

export interface InterventionResult {
  decision: InterventionDecision;
  diagnostics: InterventionDiagnostics;
}

export interface ProcessTurnResult {
  state: ConversationState;
  decision: InterventionDecision;
  diagnostics: InterventionDiagnostics & { stateDegraded: boolean };
}

const DEFAULT_MIN_CONFIDENCE = 0.5;

function listenDecision(reason: string, confidence = 1): InterventionDecision {
  return {
    shouldSpeak: false,
    action: 'LISTEN',
    reason,
    confidence,
  };
}

function normalizeTokens(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2);
  return new Set(cleaned);
}

function tokenSimilarity(a: string, b: string): number {
  const setA = normalizeTokens(a);
  const setB = normalizeTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function isRepeatingAction(
  previous: PastIntervention[],
  action: SpokenInterventionAction,
  reason: string,
  targetParticipant?: string,
): boolean {
  const recent = previous.slice(-3);
  return recent.some(
    (item) =>
      item.action === action &&
      (item.targetParticipant ?? undefined) === (targetParticipant ?? undefined) &&
      tokenSimilarity(item.reason, reason) >= 0.75,
  );
}

function isRepeatingUtterance(previous: PastIntervention[], utterance: string): boolean {
  const normalizedNew = utterance.trim().toLowerCase();
  return previous.some((item) => {
    const normalizedPrev = item.spokenContribution.trim().toLowerCase();
    if (normalizedPrev === normalizedNew) return true;
    return tokenSimilarity(item.spokenContribution, utterance) >= 0.75;
  });
}

/**
 * Ensures at most one question is asked in a single FairTalk contribution.
 */
function enforceSingleQuestion(text: string): string {
  const firstQuestionIdx = text.indexOf('?');
  if (firstQuestionIdx === -1) {
    return text.trim();
  }
  const secondQuestionIdx = text.indexOf('?', firstQuestionIdx + 1);
  if (secondQuestionIdx === -1) {
    return text.trim();
  }
  return text.slice(0, firstQuestionIdx + 1).trim();
}

/**
 * Three-stage FairTalk intervention decision pipeline:
 * 1. Determine whether FairTalk should speak.
 * 2. Determine the intervention type.
 * 3. Generate a concise spoken contribution (never generated for LISTEN).
 */
export async function evaluateIntervention(
  state: ConversationState,
  options: EvaluateInterventionOptions,
): Promise<InterventionResult> {
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const diagnostics: InterventionDiagnostics = {
    stagesRun: [],
    degraded: false,
    suppressedRepetition: false,
    errors: [],
  };

  if (options.latestMessage?.isTurnComplete === false) {
    return {
      decision: listenDecision('Participant turn is still in progress.'),
      diagnostics,
    };
  }

  if (state.turnCount === 0 || state.recentTurns.length === 0) {
    return {
      decision: listenDecision('Insufficient conversation context to intervene.'),
      diagnostics,
    };
  }

  if (
    options.latestMessage !== undefined &&
    options.latestMessage.content.trim().length === 0
  ) {
    return {
      decision: listenDecision('Empty participant message; continuing to listen.'),
      diagnostics,
    };
  }

  // Stage 1: Should FairTalk speak?
  diagnostics.stagesRun.push('should_speak');
  const speakPrompt = buildShouldSpeakPrompt(state);
  let speakRaw: string;
  try {
    speakRaw = await options.llm.completeJSON({
      stage: 'should_speak',
      system: speakPrompt.system,
      user: speakPrompt.user,
      temperature: 0.1,
    });
  } catch (err) {
    diagnostics.degraded = true;
    diagnostics.errors.push(
      `Stage 1 (should_speak) LLM failure: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      decision: listenDecision('Defaulting to LISTEN after LLM API failure.', 0),
      diagnostics,
    };
  }

  const speakParsed = parseAndValidate(speakRaw, validateSpeakDecision);
  if (!speakParsed.ok) {
    diagnostics.degraded = true;
    diagnostics.errors.push(`Stage 1 (should_speak) invalid output: ${speakParsed.error}`);
    return {
      decision: listenDecision('Defaulting to LISTEN after malformed decision output.', 0),
      diagnostics,
    };
  }

  if (!speakParsed.data.shouldSpeak || speakParsed.data.confidence < minConfidence) {
    return {
      decision: listenDecision(speakParsed.data.reason, speakParsed.data.confidence),
      diagnostics,
    };
  }

  // Stage 2: Which intervention type fits best?
  diagnostics.stagesRun.push('select_action');
  const actionPrompt = buildSelectActionPrompt(state, speakParsed.data.reason);
  let actionRaw: string;
  try {
    actionRaw = await options.llm.completeJSON({
      stage: 'select_action',
      system: actionPrompt.system,
      user: actionPrompt.user,
      temperature: 0.1,
    });
  } catch (err) {
    diagnostics.degraded = true;
    diagnostics.errors.push(
      `Stage 2 (select_action) LLM failure: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      decision: listenDecision('Defaulting to LISTEN after action selection LLM failure.', 0),
      diagnostics,
    };
  }

  const actionParsed = parseAndValidate(actionRaw, validateActionSelection);
  if (!actionParsed.ok) {
    diagnostics.degraded = true;
    diagnostics.errors.push(`Stage 2 (select_action) invalid output: ${actionParsed.error}`);
    return {
      decision: listenDecision('Defaulting to LISTEN after malformed action selection.', 0),
      diagnostics,
    };
  }

  if (actionParsed.data.confidence < minConfidence) {
    return {
      decision: listenDecision(
        `Intervention confidence (${actionParsed.data.confidence}) below threshold; listening instead.`,
        actionParsed.data.confidence,
      ),
      diagnostics,
    };
  }

  if (
    isRepeatingAction(
      state.previousInterventions,
      actionParsed.data.action,
      actionParsed.data.reason,
      actionParsed.data.targetParticipant,
    )
  ) {
    diagnostics.suppressedRepetition = true;
    return {
      decision: listenDecision(
        `Suppressed repeated ${actionParsed.data.action} intervention.`,
        actionParsed.data.confidence,
      ),
      diagnostics,
    };
  }

  // Stage 3: What should FairTalk say?
  diagnostics.stagesRun.push('generate_utterance');
  const utterancePrompt = buildGenerateUtterancePrompt(
    state,
    actionParsed.data.action,
    actionParsed.data.reason,
    actionParsed.data.targetParticipant,
  );
  let utteranceRaw: string;
  try {
    utteranceRaw = await options.llm.completeJSON({
      stage: 'generate_utterance',
      system: utterancePrompt.system,
      user: utterancePrompt.user,
      temperature: 0.3,
    });
  } catch (err) {
    diagnostics.degraded = true;
    diagnostics.errors.push(
      `Stage 3 (generate_utterance) LLM failure: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      decision: listenDecision('Defaulting to LISTEN after utterance generation LLM failure.', 0),
      diagnostics,
    };
  }

  const utteranceParsed = parseAndValidate(utteranceRaw, validateUtteranceGeneration);
  if (!utteranceParsed.ok) {
    diagnostics.degraded = true;
    diagnostics.errors.push(`Stage 3 (generate_utterance) invalid output: ${utteranceParsed.error}`);
    return {
      decision: listenDecision('Defaulting to LISTEN after malformed utterance output.', 0),
      diagnostics,
    };
  }

  const spokenContribution = enforceSingleQuestion(utteranceParsed.data.spokenContribution);

  if (isRepeatingUtterance(state.previousInterventions, spokenContribution)) {
    diagnostics.suppressedRepetition = true;
    return {
      decision: listenDecision(
        'Suppressed spoken contribution that repeated a previous intervention.',
        actionParsed.data.confidence,
      ),
      diagnostics,
    };
  }

  const combinedConfidence = Math.min(speakParsed.data.confidence, actionParsed.data.confidence);
  const candidateDecision: InterventionDecision = {
    shouldSpeak: true,
    action: actionParsed.data.action,
    reason: actionParsed.data.reason,
    confidence: combinedConfidence,
    targetParticipant: actionParsed.data.targetParticipant,
    spokenContribution,
  };

  const finalCheck = validateInterventionDecision(candidateDecision);
  if (!finalCheck.ok) {
    diagnostics.degraded = true;
    diagnostics.errors.push(`Final decision validation failed: ${finalCheck.error}`);
    return {
      decision: listenDecision('Defaulting to LISTEN after decision validation error.', 0),
      diagnostics,
    };
  }

  return {
    decision: finalCheck.data,
    diagnostics,
  };
}

/**
 * Convenience orchestrator for a single incoming participant message:
 * updates conversation state, evaluates whether/how to intervene, and records any spoken intervention.
 */
export async function processTurn(
  state: ConversationState,
  message: ParticipantMessage,
  options: Omit<EvaluateInterventionOptions, 'latestMessage'>,
): Promise<ProcessTurnResult> {
  const stateResult = await updateConversationState(state, message, options.llm);
  const interventionResult = await evaluateIntervention(stateResult.state, {
    llm: options.llm,
    latestMessage: message,
    minConfidence: options.minConfidence,
  });

  const nextState = recordIntervention(stateResult.state, interventionResult.decision);
  const errors = stateResult.error
    ? [stateResult.error, ...interventionResult.diagnostics.errors]
    : interventionResult.diagnostics.errors;

  return {
    state: nextState,
    decision: interventionResult.decision,
    diagnostics: {
      ...interventionResult.diagnostics,
      errors,
      stateDegraded: stateResult.degraded,
      degraded: stateResult.degraded || interventionResult.diagnostics.degraded,
    },
  };
}
