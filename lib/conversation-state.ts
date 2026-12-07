import type { LLMClient } from './llm-provider.ts';
import { buildStateUpdatePrompt } from './prompts.ts';
import {
  parseAndValidate,
  validateStateUpdateOutput,
  type ConversationState,
  type InterventionDecision,
  type ParticipantMessage,
  type ParticipantState,
} from './schemas.ts';

export const MAX_RECENT_TURNS = 6;
export const MAX_RECENT_ARGUMENTS = 8;
export const MAX_PREVIOUS_INTERVENTIONS = 10;

export interface CreateInitialStateOptions {
  conversationId?: string;
  topic?: string;
}

export interface StateUpdateResult {
  state: ConversationState;
  degraded: boolean;
  error?: string;
}

export function createInitialState(options: CreateInitialStateOptions = {}): ConversationState {
  return {
    conversationId: options.conversationId ?? `conv-${Date.now()}`,
    topic: options.topic?.trim() || 'General discussion',
    turnCount: 0,
    participants: [],
    assumptions: [],
    sharedInterests: [],
    disagreements: [],
    unresolvedQuestions: [],
    recentArguments: [],
    recentTurns: [],
    previousInterventions: [],
  };
}

function upsertParticipantBase(
  participants: ParticipantState[],
  message: ParticipantMessage,
): ParticipantState[] {
  const existing = participants.find((p) => p.id === message.participantId);
  if (existing) {
    if (message.participantName && message.participantName !== existing.name) {
      return participants.map((p) =>
        p.id === message.participantId ? { ...p, name: message.participantName! } : p,
      );
    }
    return participants.map((p) => ({ ...p }));
  }

  return [
    ...participants.map((p) => ({ ...p })),
    {
      id: message.participantId,
      name: message.participantName ?? message.participantId,
      position: '',
      motivations: [],
      concerns: [],
    },
  ];
}

function mergeParticipants(
  existing: ParticipantState[],
  updated: ParticipantState[],
): ParticipantState[] {
  const byId = new Map<string, ParticipantState>();
  for (const p of existing) {
    byId.set(p.id, p);
  }
  for (const p of updated) {
    byId.set(p.id, p);
  }
  return Array.from(byId.values());
}

/**
 * Evolves the compact conversation state with a new participant message.
 * Maintains bounded sliding windows so full transcripts are never appended to prompts.
 * Falls back cleanly on LLM API or schema validation failures without losing deterministic state.
 */
export async function updateConversationState(
  state: ConversationState,
  message: ParticipantMessage,
  llm: LLMClient,
): Promise<StateUpdateResult> {
  const nextTurnIndex = state.turnCount + 1;
  const speakerName =
    message.participantName ??
    state.participants.find((p) => p.id === message.participantId)?.name ??
    message.participantId;

  const baseParticipants = upsertParticipantBase(state.participants, message);
  const nextRecentTurns = [
    ...state.recentTurns,
    {
      turnIndex: nextTurnIndex,
      participantId: message.participantId,
      participantName: speakerName,
      content: message.content,
    },
  ].slice(-MAX_RECENT_TURNS);

  const deterministicState: ConversationState = {
    ...state,
    turnCount: nextTurnIndex,
    participants: baseParticipants,
    recentTurns: nextRecentTurns,
  };

  if (message.content.trim().length === 0) {
    return {
      state: deterministicState,
      degraded: false,
    };
  }

  const prompt = buildStateUpdatePrompt(state, message);

  let rawResponse: string;
  try {
    rawResponse = await llm.completeJSON({
      stage: 'state_update',
      system: prompt.system,
      user: prompt.user,
      temperature: 0.1,
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      state: deterministicState,
      degraded: true,
      error: `State update LLM call failed: ${errorMsg}`,
    };
  }

  const validated = parseAndValidate(rawResponse, validateStateUpdateOutput);
  if (!validated.ok) {
    return {
      state: deterministicState,
      degraded: true,
      error: `Malformed state update output: ${validated.error}`,
    };
  }

  const parsed = validated.data;
  const nextRecentArguments =
    parsed.newArgumentSummary.length > 0
      ? [
          ...state.recentArguments,
          {
            participantId: message.participantId,
            summary: parsed.newArgumentSummary,
            turnIndex: nextTurnIndex,
          },
        ].slice(-MAX_RECENT_ARGUMENTS)
      : [...state.recentArguments];

  return {
    state: {
      ...deterministicState,
      topic: parsed.topic || deterministicState.topic,
      participants: mergeParticipants(baseParticipants, parsed.participants),
      assumptions: parsed.assumptions,
      sharedInterests: parsed.sharedInterests,
      disagreements: parsed.disagreements,
      unresolvedQuestions: parsed.unresolvedQuestions,
      recentArguments: nextRecentArguments,
    },
    degraded: false,
  };
}

export function recordIntervention(
  state: ConversationState,
  decision: InterventionDecision,
): ConversationState {
  if (decision.action === 'LISTEN' || !decision.shouldSpeak || !decision.spokenContribution) {
    return state;
  }

  return {
    ...state,
    previousInterventions: [
      ...state.previousInterventions,
      {
        turnIndex: state.turnCount,
        action: decision.action,
        targetParticipant: decision.targetParticipant,
        reason: decision.reason,
        spokenContribution: decision.spokenContribution,
      },
    ].slice(-MAX_PREVIOUS_INTERVENTIONS),
  };
}
