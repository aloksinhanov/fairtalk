import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../../lib/conversation-state.ts';
import { processTurn } from '../../lib/intervention-engine.ts';
import type { ConversationState } from '../../lib/schemas.ts';
import { MockLLMClient } from '../intervention-tests/mock-llm.ts';

function buildSeededTwoPersonState(): ConversationState {
  return {
    ...createInitialState({ conversationId: 'scenario-seed', topic: 'Loan prepayment vs. investing' }),
    turnCount: 2,
    participants: [
      {
        id: 'maya',
        name: 'Maya',
        position: 'Prepay the 6.5% mortgage',
        motivations: ['Debt freedom', 'Guaranteed savings'],
        concerns: ['Market downturn'],
      },
      {
        id: 'liam',
        name: 'Liam',
        position: 'Invest surplus cash in index funds',
        motivations: ['Long-term compounding'],
        concerns: ['Opportunity cost'],
      },
    ],
    sharedInterests: ['Financial security'],
    disagreements: [
      {
        id: 'd1',
        topic: 'Prepay 6.5% loan vs. invest in equities',
        participantIds: ['maya', 'liam'],
        summary: 'Maya prefers guaranteed debt payoff; Liam prefers higher expected market return.',
        underlyingTension: 'Certainty vs. expected upside',
        status: 'open',
      },
    ],
    recentArguments: [
      { participantId: 'maya', summary: 'Prefers guaranteed 6.5% payoff.', turnIndex: 1 },
      { participantId: 'liam', summary: 'Prefers 9% expected index fund return.', turnIndex: 2 },
    ],
    recentTurns: [
      {
        turnIndex: 1,
        participantId: 'maya',
        participantName: 'Maya',
        content: 'Paying off the 6.5% mortgage gives guaranteed relief.',
      },
      {
        turnIndex: 2,
        participantId: 'liam',
        participantName: 'Liam',
        content: 'Index funds historically return more over 15 years.',
      },
    ],
  };
}

test('Scenario 1: One participant explains their preference for loan prepayment', async () => {
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: [
        {
          id: 'maya',
          name: 'Maya',
          position: 'Prepay 6.5% mortgage early',
          motivations: ['Guaranteed 6.5% return', 'Peace of mind'],
          concerns: ['Carrying long-term debt'],
        },
      ],
      assumptions: [],
      sharedInterests: [],
      disagreements: [],
      unresolvedQuestions: ['What alternative uses of surplus cash are being considered?'],
      newArgumentSummary: 'Maya wants to prepay the 6.5% loan for guaranteed savings and peace of mind.',
    },
    should_speak: {
      shouldSpeak: false,
      reason: 'Only one participant has spoken; wait for the other perspective.',
      confidence: 0.92,
    },
  });

  const initial = createInitialState({ conversationId: 's1' });
  const res = await processTurn(
    initial,
    {
      participantId: 'maya',
      participantName: 'Maya',
      content: 'I prefer prepaying our 6.5% loan early because the savings are guaranteed and debt stresses me out.',
    },
    { llm },
  );

  assert.equal(res.state.participants.length, 1);
  assert.equal(res.state.participants[0].id, 'maya');
  assert.match(res.state.participants[0].position, /6\.5%|prepay/i);
  assert.equal(res.decision.action, 'LISTEN');
  assert.equal(res.decision.spokenContribution, undefined);
});

test('Scenario 2: Another participant prefers investing', async () => {
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: [
        {
          id: 'maya',
          name: 'Maya',
          position: 'Prepay 6.5% mortgage early',
          motivations: ['Guaranteed savings', 'Peace of mind'],
          concerns: ['Market volatility'],
        },
        {
          id: 'liam',
          name: 'Liam',
          position: 'Invest surplus in diversified index funds',
          motivations: ['Long-term compounding', 'Liquidity'],
          concerns: ['Tying up cash in home equity'],
        },
      ],
      assumptions: [],
      sharedInterests: ['Growing household net worth'],
      disagreements: [
        {
          id: 'd1',
          topic: 'Surplus allocation',
          participantIds: ['maya', 'liam'],
          summary: 'Maya wants guaranteed debt payoff; Liam wants higher expected market growth.',
          status: 'open',
        },
      ],
      unresolvedQuestions: [],
      newArgumentSummary: 'Liam favors index funds for higher long-term compounding and liquidity.',
    },
    should_speak: {
      shouldSpeak: false,
      reason: 'Both positions are now clearly stated without confusion yet.',
      confidence: 0.85,
    },
  });

  const stateAfterTurn1: ConversationState = {
    ...createInitialState({ conversationId: 's2', topic: 'Loan prepayment vs. investing' }),
    turnCount: 1,
    participants: [
      {
        id: 'maya',
        name: 'Maya',
        position: 'Prepay 6.5% mortgage early',
        motivations: ['Guaranteed savings', 'Peace of mind'],
        concerns: ['Market volatility'],
      },
    ],
    recentTurns: [
      {
        turnIndex: 1,
        participantId: 'maya',
        participantName: 'Maya',
        content: 'I prefer prepaying our 6.5% mortgage.',
      },
    ],
  };

  const res = await processTurn(
    stateAfterTurn1,
    {
      participantId: 'liam',
      participantName: 'Liam',
      content: 'I would rather invest in diversified index funds for higher long-term compounding and liquidity.',
    },
    { llm },
  );

  assert.equal(res.state.participants.length, 2);
  const liam = res.state.participants.find((p) => p.id === 'liam');
  assert.ok(liam);
  assert.match(liam.position, /invest|index/i);
  assert.equal(res.state.disagreements.length, 1);
  assert.equal(res.decision.action, 'LISTEN');
});

test('Scenario 3: FairTalk identifies the underlying disagreement', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [],
      sharedInterests: ['Long-term financial resilience'],
      disagreements: [
        {
          id: 'd1',
          topic: 'Certainty vs. expected return',
          participantIds: ['maya', 'liam'],
          summary: 'Debating debt payoff vs. market investing.',
          underlyingTension: 'Guaranteed risk-free relief vs. probabilistic long-term upside',
          status: 'open',
        },
      ],
      unresolvedQuestions: ['How much certainty is worth giving up expected return for?'],
      newArgumentSummary: 'Both participants restated opposing risk-reward preferences.',
    },
    should_speak: {
      shouldSpeak: true,
      reason: 'Naming the underlying tradeoff between certainty and expected return helps reframe the debate.',
      confidence: 0.88,
    },
    select_action: {
      action: 'CONNECT',
      reason: 'Surface the underlying value tradeoff rather than arguing rates.',
      confidence: 0.87,
    },
    generate_utterance: {
      spokenContribution:
        'You both want long-term financial security, but are optimizing for different risks: Maya is minimizing certainty risk while Liam is minimizing opportunity cost. Which risk feels heavier over the next five years?',
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'maya',
      participantName: 'Maya',
      content: 'Even if stocks win on average, I cannot stand knowing the 6.5% interest clock is ticking.',
    },
    { llm },
  );

  assert.ok(res.state.disagreements[0].underlyingTension);
  assert.equal(res.decision.shouldSpeak, true);
  assert.equal(res.decision.action, 'CONNECT');
  assert.ok(res.decision.spokenContribution);
});

test('Scenario 4: Both participants make strong arguments (balanced handling)', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [],
      sharedInterests: ['Optimizing net worth safely', 'Maintaining liquidity'],
      disagreements: state.disagreements,
      unresolvedQuestions: ['What balance between liquidity and guaranteed return fits your horizon?'],
      newArgumentSummary: 'Liam acknowledges after-tax certainty while noting liquidity of index funds.',
    },
    should_speak: {
      shouldSpeak: true,
      reason: 'Both made strong, valid points; connecting their shared principles keeps the exchange balanced.',
      confidence: 0.83,
    },
    select_action: {
      action: 'CONNECT',
      reason: 'Acknowledge the strength of both positions equally without picking a winner.',
      confidence: 0.84,
    },
    generate_utterance: {
      spokenContribution:
        'Both cases hold weight: Maya highlights a guaranteed after-tax return, while Liam highlights liquidity and long-term compounding. Would testing a hybrid split help compare both benefits?',
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'liam',
      participantName: 'Liam',
      content: 'Fair point on the guaranteed after-tax rate, though index funds also keep our money liquid if an emergency hits.',
    },
    { llm },
  );

  assert.equal(res.decision.shouldSpeak, true);
  assert.equal(res.decision.action, 'CONNECT');
  assert.equal(res.decision.targetParticipant, undefined);
  assert.ok(res.decision.spokenContribution);
});

test('Scenario 5: One participant makes an unsupported assumption -> CHALLENGE', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [
        {
          id: 'a1',
          participantId: 'liam',
          statement: 'Index funds are guaranteed to earn 10% every single year with zero downside.',
          supported: false,
          note: 'Conflates historical long-run averages with risk-free annual returns.',
        },
      ],
      sharedInterests: ['Growing savings'],
      disagreements: state.disagreements,
      unresolvedQuestions: ['How would a multi-year market drawdown affect this plan?'],
      newArgumentSummary: 'Liam claims stocks guarantee 10% every year.',
    },
    should_speak: {
      shouldSpeak: true,
      reason: 'Unsupported assumption treats volatile equity returns as risk-free.',
      confidence: 0.91,
    },
    select_action: {
      action: 'CHALLENGE',
      reason: 'Question the assumption that market returns are guaranteed every year.',
      confidence: 0.9,
      targetParticipant: 'liam',
    },
    generate_utterance: {
      spokenContribution:
        'Historical averages smooth out big swings—if the market drops 20% next year, how would that affect your comfort with skipping the guaranteed 6.5% payoff?',
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'liam',
      participantName: 'Liam',
      content: 'Stocks always return 10% every year, so there is literally no downside to investing instead.',
    },
    { llm },
  );

  assert.equal(res.state.assumptions.some((a) => !a.supported), true);
  assert.equal(res.decision.shouldSpeak, true);
  assert.equal(res.decision.action, 'CHALLENGE');
  assert.equal(res.decision.targetParticipant, 'liam');
  assert.ok(res.decision.spokenContribution);
});

test('Scenario 6: Participants repeat the same arguments -> ADVANCE', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [],
      sharedInterests: ['Financial security'],
      disagreements: state.disagreements,
      unresolvedQuestions: ['What time horizon and emergency buffer apply?'],
      newArgumentSummary: 'Maya repeats the guaranteed 6.5% point without adding new criteria.',
    },
    should_speak: {
      shouldSpeak: true,
      reason: 'Discussion is looping on the same rate comparison.',
      confidence: 0.86,
    },
    select_action: {
      action: 'ADVANCE',
      reason: 'Introduce liquidity and time horizon to break the repetitive loop.',
      confidence: 0.88,
    },
    generate_utterance: {
      spokenContribution:
        'You have both stated the rate comparison clearly. To move past the loop, how many months of liquid emergency savings do you want untouched before putting money toward either option?',
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'maya',
      participantName: 'Maya',
      content: 'Again, 6.5% guaranteed is 6.5% guaranteed, that is all there is to it.',
    },
    { llm },
  );

  assert.equal(res.decision.shouldSpeak, true);
  assert.equal(res.decision.action, 'ADVANCE');
  assert.ok(res.decision.spokenContribution);
});

test('Scenario 7: Participants misunderstand each other -> CLARIFY', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [],
      sharedInterests: ['Protecting family stability'],
      disagreements: [
        {
          id: 'd2',
          topic: 'Meaning of "paying down fast"',
          participantIds: ['maya', 'liam'],
          summary: 'Liam thinks Maya wants to drain all savings; Maya only meant surplus monthly cash.',
          status: 'open',
        },
      ],
      unresolvedQuestions: ['Are we talking about existing emergency savings or only monthly surplus?'],
      newArgumentSummary: 'Liam objects to emptying the emergency fund, misunderstanding Maya.',
    },
    should_speak: {
      shouldSpeak: true,
      reason: 'Participants appear to be talking past each other about which funds are being allocated.',
      confidence: 0.9,
    },
    select_action: {
      action: 'CLARIFY',
      reason: 'Clarify whether the proposal touches emergency reserves or only monthly surplus.',
      confidence: 0.89,
    },
    generate_utterance: {
      spokenContribution:
        'Quick check—Liam seems worried about touching the emergency fund, while Maya may only mean monthly surplus. Maya, are you keeping the emergency reserve intact?',
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'liam',
      participantName: 'Liam',
      content: 'Emptying our entire savings account to pay down the house would leave us completely exposed!',
    },
    { llm },
  );

  assert.equal(res.decision.shouldSpeak, true);
  assert.equal(res.decision.action, 'CLARIFY');
  assert.ok(res.decision.spokenContribution);
});

test('Scenario 8: Both reach a common understanding -> CONVERGE', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: [
        {
          id: 'maya',
          name: 'Maya',
          position: 'Protect emergency fund first, then split surplus',
          motivations: ['Security', 'Compromise'],
          concerns: [],
        },
        {
          id: 'liam',
          name: 'Liam',
          position: 'Protect emergency fund first, then split surplus',
          motivations: ['Liquidity', 'Growth'],
          concerns: [],
        },
      ],
      assumptions: [],
      sharedInterests: ['6-month emergency buffer first', 'Splitting remaining surplus'],
      disagreements: [
        {
          id: 'd1',
          topic: 'Prepayment vs. investing',
          participantIds: ['maya', 'liam'],
          summary: 'Agreed in principle on emergency fund first and a split.',
          status: 'resolved',
        },
      ],
      unresolvedQuestions: ['What exact split percentage to try for the next 6 months?'],
      newArgumentSummary: 'Maya agrees to keeping 6 months liquid and splitting surplus.',
    },
    should_speak: {
      shouldSpeak: true,
      reason: 'Both participants converged on shared principles and are ready for a concrete next step.',
      confidence: 0.89,
    },
    select_action: {
      action: 'CONVERGE',
      reason: 'Summarize the shared agreement and invite a concrete next step.',
      confidence: 0.9,
    },
    generate_utterance: {
      spokenContribution:
        'It sounds like you both agree on locking in a 6-month emergency fund first and splitting surplus after that. Would a 50/50 trial for the next six months feel like a fair starting point?',
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'maya',
      participantName: 'Maya',
      content: 'Okay, if we keep six months of cash untouched first, splitting the rest between the loan and index funds makes total sense.',
    },
    { llm },
  );

  assert.equal(res.state.disagreements[0].status, 'resolved');
  assert.equal(res.decision.shouldSpeak, true);
  assert.equal(res.decision.action, 'CONVERGE');
  assert.ok(res.decision.spokenContribution);
});

test('Scenario 9: Participants disagree without hostility', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [],
      sharedInterests: ['Respectful exploration', 'Long-term stability'],
      disagreements: [
        {
          id: 'd1',
          topic: 'Risk tolerance difference',
          participantIds: ['maya', 'liam'],
          summary: 'Calm, respectful difference in risk preference.',
          underlyingTension: 'Personal comfort with leverage vs. expected growth',
          status: 'clarified',
        },
      ],
      unresolvedQuestions: [],
      newArgumentSummary: 'Liam respects Maya’s risk comfort while still leaning toward investing.',
    },
    should_speak: {
      shouldSpeak: false,
      reason: 'Participants are disagreeing constructively and calmly on their own; no intervention needed.',
      confidence: 0.87,
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'liam',
      participantName: 'Liam',
      content: 'I totally respect why debt feels stressful to you, even though I still lean toward staying invested.',
    },
    { llm },
  );

  assert.equal(res.state.disagreements[0].status, 'clarified');
  assert.equal(res.decision.action, 'LISTEN');
  assert.equal(res.decision.shouldSpeak, false);
  assert.equal(res.decision.spokenContribution, undefined);
});

test('Scenario 10: FairTalk has nothing useful to add and chooses LISTEN', async () => {
  const state = buildSeededTwoPersonState();
  const llm = new MockLLMClient({
    state_update: {
      topic: 'Loan prepayment vs. investing',
      participants: state.participants,
      assumptions: [],
      sharedInterests: ['Financial security'],
      disagreements: state.disagreements,
      unresolvedQuestions: [],
      newArgumentSummary: 'Maya asks Liam for his spreadsheet numbers.',
    },
    should_speak: {
      shouldSpeak: false,
      reason: 'Participants are constructively exchanging concrete numbers; FairTalk would only add noise.',
      confidence: 0.94,
    },
  });

  const res = await processTurn(
    state,
    {
      participantId: 'maya',
      participantName: 'Maya',
      content: 'Can you share the tax-adjusted numbers you ran last weekend so we can look at them together?',
    },
    { llm },
  );

  assert.equal(res.decision.shouldSpeak, false);
  assert.equal(res.decision.action, 'LISTEN');
  assert.equal(res.decision.spokenContribution, undefined);
  assert.deepEqual(res.diagnostics.stagesRun, ['should_speak']);
});
