import { createInitialState, updateConversationState } from '../../../lib/conversation-state.ts';
import { processTurn } from '../../../lib/intervention-engine.ts';
import { createLLMClientFromEnv, LLMProviderError } from '../../../lib/llm-provider.ts';
import {
  validateConversationState,
  validateParticipantMessage,
  type ConversationState,
} from '../../../lib/schemas.ts';

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return Response.json({ error: 'Request body must be a JSON object' }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  const messageResult = validateParticipantMessage(payload.message);
  if (!messageResult.ok) {
    return Response.json({ error: `Invalid message: ${messageResult.error}` }, { status: 400 });
  }

  let state: ConversationState;
  if (payload.state !== undefined) {
    const stateResult = validateConversationState(payload.state);
    if (!stateResult.ok) {
      return Response.json({ error: `Invalid state: ${stateResult.error}` }, { status: 400 });
    }
    state = stateResult.data;
  } else {
    state = createInitialState({
      conversationId: typeof payload.conversationId === 'string' ? payload.conversationId : undefined,
      topic: typeof payload.topic === 'string' ? payload.topic : undefined,
    });
  }

  const shouldEvaluate =
    typeof payload.evaluateIntervention === 'boolean' ? payload.evaluateIntervention : true;

  let llm;
  try {
    llm = createLLMClientFromEnv();
  } catch (err) {
    const message = err instanceof LLMProviderError ? err.message : 'LLM configuration error';
    return Response.json({ error: message }, { status: 503 });
  }

  if (!shouldEvaluate) {
    const updated = await updateConversationState(state, messageResult.data, llm);
    return Response.json({
      state: updated.state,
      diagnostics: {
        stateDegraded: updated.degraded,
        errors: updated.error ? [updated.error] : [],
      },
    });
  }

  const minConfidence =
    typeof payload.minConfidence === 'number' ? payload.minConfidence : undefined;

  const result = await processTurn(state, messageResult.data, {
    llm,
    minConfidence,
  });

  return Response.json(result);
}
