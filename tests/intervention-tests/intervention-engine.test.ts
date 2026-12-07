import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../../lib/conversation-state.ts';
import { evaluateIntervention } from '../../lib/intervention-engine.ts';
import type { ConversationState } from '../../lib/schemas.ts';
import { MockLLMClient } from './mock-llm.ts';

function sampleState(): ConversationState {
  return {
    ...createInitialState({ conversationId: 'eng-test', topic: 'Mortgage vs Index Funds' }),
    turnCount: 2,
    participants: [
      {
        id: 'p1',
        name: 'Alice',
        position: 'Prepay mortgage',
        motivations: ['Certainty'],
        concerns: ['Market crash'],
      },
      {
        id: 'p2',
        name: 'Bob',
        position: 'Invest in equities',
        motivations: ['Higher return'],
        concerns: ['Opportunity cost'],
      },
    ],
    recentTurns: [
      { turnIndex: 1, participantId: 'p1', participantName: 'Alice', content: 'I prefer paying off debt.' },
      { turnIndex: 2, participantId: 'p2', participantName: 'Bob', content: 'Investing yields more.' },
    ],
  };
}

test('does not call select_action or generate_utterance when Stage 1 chooses LISTEN', async () => {
  const llm = new MockLLMClient({
    should_speak: () =>
      JSON.stringify({
        shouldSpeak: false,
        reason: 'Participants are making clear progress without assistance.',
        confidence: 0.91,
      }),
  });

  const result = await evaluateIntervention(sampleState(), { llm });
  assert.equal(result.decision.shouldSpeak, false);
  assert.equal(result.decision.action, 'LISTEN');
  assert.equal(result.decision.spokenContribution, undefined);
  assert.deepEqual(result.diagnostics.stagesRun, ['should_speak']);
});

test('never interrupts an ongoing participant turn (isTurnComplete=false)', async () => {
  const llm = new MockLLMClient();
  const result = await evaluateIntervention(sampleState(), {
    llm,
    latestMessage: {
      participantId: 'p1',
      content: 'So what I was starting to say is...',
      isTurnComplete: false,
    },
  });

  assert.equal(result.decision.action, 'LISTEN');
  assert.equal(result.decision.shouldSpeak, false);
  assert.equal(result.decision.spokenContribution, undefined);
  assert.equal(llm.requests.length, 0);
});

test('suppresses repeated intervention and suppresses spokenContribution', async () => {
  const state = sampleState();
  state.previousInterventions = [
    {
      turnIndex: 2,
      action: 'CHALLENGE',
      targetParticipant: 'p2',
      reason: 'Bob assumes 9% market returns are guaranteed every year.',
      spokenContribution: 'Market averages vary year to year; how would a downturn affect your plan?',
    },
  ];

  const llm = new MockLLMClient({
    should_speak: () =>
      JSON.stringify({
        shouldSpeak: true,
        reason: 'Still noticing return assumption',
        confidence: 0.85,
      }),
    select_action: () =>
      JSON.stringify({
        action: 'CHALLENGE',
        targetParticipant: 'p2',
        reason: 'Bob assumes 9% market returns are guaranteed every year.',
        confidence: 0.85,
      }),
  });

  const result = await evaluateIntervention(state, { llm });
  assert.equal(result.decision.action, 'LISTEN');
  assert.equal(result.decision.shouldSpeak, false);
  assert.equal(result.decision.spokenContribution, undefined);
  assert.equal(result.diagnostics.suppressedRepetition, true);
  assert.deepEqual(result.diagnostics.stagesRun, ['should_speak', 'select_action']);
});

test('enforces at most one question in generated spokenContribution', async () => {
  const llm = new MockLLMClient({
    should_speak: () => JSON.stringify({ shouldSpeak: true, reason: 'Clarify goal', confidence: 0.85 }),
    select_action: () =>
      JSON.stringify({ action: 'CLARIFY', reason: 'Unclear timeline', confidence: 0.84 }),
    generate_utterance: () =>
      JSON.stringify({
        spokenContribution:
          'What time horizon are you both using here? Also, do you need the cash in five years?',
      }),
  });

  const result = await evaluateIntervention(sampleState(), { llm });
  assert.equal(result.decision.action, 'CLARIFY');
  assert.equal(result.decision.spokenContribution, 'What time horizon are you both using here?');
});

test('falls back safely to LISTEN when Stage 2 or Stage 3 fails or returns malformed JSON', async () => {
  const badActionLLM = new MockLLMClient({
    should_speak: () => JSON.stringify({ shouldSpeak: true, reason: 'Worth stepping in', confidence: 0.8 }),
    select_action: () => JSON.stringify({ action: 'INVALID_ACTION', reason: 'Nope', confidence: 0.9 }),
  });

  const res1 = await evaluateIntervention(sampleState(), { llm: badActionLLM });
  assert.equal(res1.decision.action, 'LISTEN');
  assert.equal(res1.decision.spokenContribution, undefined);
  assert.equal(res1.diagnostics.degraded, true);

  const failingUtteranceLLM = new MockLLMClient({
    should_speak: () => JSON.stringify({ shouldSpeak: true, reason: 'Worth stepping in', confidence: 0.8 }),
    select_action: () =>
      JSON.stringify({ action: 'CONNECT', reason: 'Shared priority', confidence: 0.85 }),
    generate_utterance: () => {
      throw new Error('503 Upstream unavailable');
    },
  });

  const res2 = await evaluateIntervention(sampleState(), { llm: failingUtteranceLLM });
  assert.equal(res2.decision.action, 'LISTEN');
  assert.equal(res2.decision.spokenContribution, undefined);
  assert.equal(res2.diagnostics.degraded, true);
  assert.ok(res2.diagnostics.errors.some((e) => e.includes('503 Upstream unavailable')));
});
