import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialState,
  MAX_RECENT_ARGUMENTS,
  MAX_RECENT_TURNS,
  updateConversationState,
} from '../../lib/conversation-state.ts';
import { MockLLMClient } from './mock-llm.ts';

test('updateConversationState evolves state and keeps recent windows bounded', async () => {
  let state = createInitialState({ conversationId: 'bounded-test', topic: 'Loan vs Invest' });
  const totalTurns = 12;

  const llm = new MockLLMClient({
    state_update: (req) => {
      // Verify the prompt uses compact bounded state rather than growing unboundedly
      const turnMatch = req.user.match(/turn (\d+)/);
      const turnNum = turnMatch ? Number(turnMatch[1]) : 1;
      return JSON.stringify({
        topic: 'Loan vs Invest',
        participants: [
          {
            id: turnNum % 2 === 1 ? 'p1' : 'p2',
            name: turnNum % 2 === 1 ? 'Alice' : 'Bob',
            position: `Position at turn ${turnNum}`,
            motivations: ['Financial security'],
            concerns: ['Risk'],
          },
        ],
        assumptions: [],
        sharedInterests: ['Long-term stability'],
        disagreements: [],
        unresolvedQuestions: [],
        newArgumentSummary: `Compact summary for turn ${turnNum}`,
      });
    },
  });

  for (let i = 1; i <= totalTurns; i += 1) {
    const res = await updateConversationState(
      state,
      {
        participantId: i % 2 === 1 ? 'p1' : 'p2',
        participantName: i % 2 === 1 ? 'Alice' : 'Bob',
        content: `Turn ${i} full message text.`,
      },
      llm,
    );
    assert.equal(res.degraded, false);
    state = res.state;
  }

  assert.equal(state.turnCount, totalTurns);
  assert.equal(state.recentTurns.length, MAX_RECENT_TURNS);
  assert.equal(state.recentTurns[0].turnIndex, totalTurns - MAX_RECENT_TURNS + 1);
  assert.equal(state.recentArguments.length, MAX_RECENT_ARGUMENTS);
  assert.equal(state.participants.length, 2);

  // Earlier turns (e.g., Turn 1) must no longer be included in the prompt window
  const lastPrompt = llm.requests[llm.requests.length - 1].user;
  assert.equal(lastPrompt.includes('Turn 1 full message text.'), false);
});

test('updateConversationState degrades gracefully on LLM failure or malformed output', async () => {
  const initial = createInitialState({ conversationId: 'degraded-test', topic: 'Housing' });
  const failingLLM = new MockLLMClient({
    state_update: () => {
      throw new Error('Network timeout');
    },
  });

  const failedRes = await updateConversationState(
    initial,
    { participantId: 'p1', participantName: 'Alice', content: 'Renting gives flexibility.' },
    failingLLM,
  );
  assert.equal(failedRes.degraded, true);
  assert.ok(failedRes.error?.includes('Network timeout'));
  assert.equal(failedRes.state.turnCount, 1);
  assert.equal(failedRes.state.participants[0].id, 'p1');
  assert.equal(failedRes.state.recentTurns.length, 1);

  const malformedLLM = new MockLLMClient({
    state_update: () => '{broken json',
  });
  const malformedRes = await updateConversationState(
    failedRes.state,
    { participantId: 'p2', participantName: 'Bob', content: 'Buying builds equity.' },
    malformedLLM,
  );
  assert.equal(malformedRes.degraded, true);
  assert.ok(malformedRes.error?.includes('Malformed state update output'));
  assert.equal(malformedRes.state.turnCount, 2);
  assert.equal(malformedRes.state.participants.length, 2);
});
