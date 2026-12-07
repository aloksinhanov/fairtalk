import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseAndValidate,
  validateActionSelection,
  validateInterventionDecision,
  validateParticipantMessage,
  validateSpeakDecision,
  validateStateUpdateOutput,
} from '../../lib/schemas.ts';

test('parseAndValidate strips markdown json code fences', () => {
  const raw = '```json\n{"shouldSpeak": false, "reason": "Waiting for context", "confidence": 0.9}\n```';
  const res = parseAndValidate(raw, validateSpeakDecision);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.shouldSpeak, false);
    assert.equal(res.data.confidence, 0.9);
  }
});

test('validateSpeakDecision rejects out-of-range confidence and malformed JSON', () => {
  const badRange = parseAndValidate(
    JSON.stringify({ shouldSpeak: true, reason: 'Needed', confidence: 1.5 }),
    validateSpeakDecision,
  );
  assert.equal(badRange.ok, false);

  const malformed = parseAndValidate('{not valid json', validateSpeakDecision);
  assert.equal(malformed.ok, false);
});

test('validateActionSelection rejects LISTEN as a spoken action', () => {
  const res = validateActionSelection({
    action: 'LISTEN',
    reason: 'Nothing to add',
    confidence: 0.8,
  });
  assert.equal(res.ok, false);
});

test('validateInterventionDecision forbids spokenContribution on LISTEN and requires it on spoken actions', () => {
  const listenWithSpeech = validateInterventionDecision({
    shouldSpeak: false,
    action: 'LISTEN',
    reason: 'Quiet turn',
    confidence: 0.95,
    spokenContribution: 'Should not be here',
  });
  assert.equal(listenWithSpeech.ok, false);

  const clarifyWithoutSpeech = validateInterventionDecision({
    shouldSpeak: true,
    action: 'CLARIFY',
    reason: 'Ambiguous term',
    confidence: 0.8,
  });
  assert.equal(clarifyWithoutSpeech.ok, false);

  const valid = validateInterventionDecision({
    shouldSpeak: true,
    action: 'CONNECT',
    reason: 'Shared concern found',
    confidence: 0.88,
    spokenContribution: 'Both of you seem focused on avoiding sudden risk.',
  });
  assert.equal(valid.ok, true);
});

test('validateParticipantMessage and validateStateUpdateOutput enforce required structure', () => {
  const badMsg = validateParticipantMessage({ participantId: '' });
  assert.equal(badMsg.ok, false);

  const validStateUpdate = validateStateUpdateOutput({
    topic: 'Budgeting',
    participants: [
      { id: 'p1', name: 'Alice', position: 'Save', motivations: ['Safety'], concerns: ['Risk'] },
    ],
    assumptions: [],
    sharedInterests: ['Stability'],
    disagreements: [],
    unresolvedQuestions: [],
    newArgumentSummary: 'Alice wants more savings.',
  });
  assert.equal(validStateUpdate.ok, true);
});
