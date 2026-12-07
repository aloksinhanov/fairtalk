import assert from 'node:assert/strict';
import test from 'node:test';
import { POST as conversationPost } from '../../app/api/conversation/route.ts';
import { POST as interventionPost } from '../../app/api/intervention/route.ts';
import { createInitialState } from '../../lib/conversation-state.ts';

test('POST /api/conversation returns 400 on invalid message payload', async () => {
  const req = new Request('http://localhost/api/conversation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { content: 'Missing participantId' } }),
  });

  const res = await conversationPost(req);
  assert.equal(res.status, 400);
});

test('POST /api/intervention returns 400 on invalid state payload', async () => {
  const req = new Request('http://localhost/api/intervention', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: { invalid: true } }),
  });

  const res = await interventionPost(req);
  assert.equal(res.status, 400);
});

test('POST /api/conversation and /api/intervention execute end-to-end with mocked fetch', async () => {
  const prevKey = process.env.OPENAI_API_KEY;
  const prevFetch = globalThis.fetch;

  process.env.OPENAI_API_KEY = 'test-key';
  let callIndex = 0;
  const responses = [
    // state_update
    JSON.stringify({
      topic: 'Prepayment vs Investing',
      participants: [
        {
          id: 'maya',
          name: 'Maya',
          position: 'Pay off mortgage',
          motivations: ['Peace of mind'],
          concerns: ['Debt'],
        },
      ],
      assumptions: [],
      sharedInterests: ['Financial security'],
      disagreements: [],
      unresolvedQuestions: [],
      newArgumentSummary: 'Maya wants to prepay her mortgage.',
    }),
    // should_speak
    JSON.stringify({
      shouldSpeak: false,
      reason: 'First turn only; listening.',
      confidence: 0.9,
    }),
    // POST /api/intervention -> should_speak
    JSON.stringify({
      shouldSpeak: true,
      reason: 'Clarify timeline',
      confidence: 0.82,
    }),
    // POST /api/intervention -> select_action
    JSON.stringify({
      action: 'CLARIFY',
      reason: 'Ask about time horizon',
      confidence: 0.85,
      targetParticipant: 'maya',
    }),
    // POST /api/intervention -> generate_utterance
    JSON.stringify({
      spokenContribution: 'How many years are left on the mortgage?',
    }),
  ];

  globalThis.fetch = (async () => {
    const content = responses[callIndex++];
    return new Response(
      JSON.stringify({ choices: [{ message: { content } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const convReq = new Request('http://localhost/api/conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: 'Prepayment vs Investing',
        message: {
          participantId: 'maya',
          participantName: 'Maya',
          content: 'I want to pay off the loan early.',
        },
      }),
    });
    const convRes = await conversationPost(convReq);
    assert.equal(convRes.status, 200);
    const convJson = (await convRes.json()) as {
      state: ReturnType<typeof createInitialState>;
      decision: { action: string };
    };
    assert.equal(convJson.state.turnCount, 1);
    assert.equal(convJson.decision.action, 'LISTEN');

    const intReq = new Request('http://localhost/api/intervention', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: convJson.state }),
    });
    const intRes = await interventionPost(intReq);
    assert.equal(intRes.status, 200);
    const intJson = (await intRes.json()) as {
      decision: { action: string; spokenContribution?: string };
      state: { previousInterventions: unknown[] };
    };
    assert.equal(intJson.decision.action, 'CLARIFY');
    assert.ok(intJson.decision.spokenContribution);
    assert.equal(intJson.state.previousInterventions.length, 1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = prevKey;
    }
  }
});
