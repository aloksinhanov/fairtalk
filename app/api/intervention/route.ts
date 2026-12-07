import { recordIntervention } from '../../../lib/conversation-state.ts';
import { evaluateIntervention } from '../../../lib/intervention-engine.ts';
import { createLLMClientFromEnv, LLMProviderError } from '../../../lib/llm-provider.ts';
import {
  validateConversationState,
  validateParticipantMessage,
  type ParticipantMessage,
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
  const stateResult = validateConversationState(payload.state);
  if (!stateResult.ok) {
    return Response.json({ error: `Invalid state: ${stateResult.error}` }, { status: 400 });
  }

  let latestMessage: ParticipantMessage | undefined;
  if (payload.latestMessage !== undefined) {
    const msgResult = validateParticipantMessage(payload.latestMessage);
    if (!msgResult.ok) {
      return Response.json(
        { error: `Invalid latestMessage: ${msgResult.error}` },
        { status: 400 },
      );
    }
    latestMessage = msgResult.data;
  }

  let llm;
  try {
    llm = createLLMClientFromEnv();
  } catch (err) {
    const message = err instanceof LLMProviderError ? err.message : 'LLM configuration error';
    return Response.json({ error: message }, { status: 503 });
  }

  const minConfidence =
    typeof payload.minConfidence === 'number' ? payload.minConfidence : undefined;

  const result = await evaluateIntervention(stateResult.data, {
    llm,
    latestMessage,
    minConfidence,
  });

  const nextState = recordIntervention(stateResult.data, result.decision);

  return Response.json({
    decision: result.decision,
    state: nextState,
    diagnostics: result.diagnostics,
  });
}
