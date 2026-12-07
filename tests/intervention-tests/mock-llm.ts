import type { LLMClient, LLMRequest, PromptStage } from '../../lib/llm-provider.ts';

export type StageHandler = (request: LLMRequest) => string | Promise<string>;
export type StageResponse = StageHandler | string | Record<string, unknown>;

function toHandler(responseOrHandler: StageResponse): StageHandler {
  if (typeof responseOrHandler === 'function') {
    return responseOrHandler;
  }
  const serialized =
    typeof responseOrHandler === 'string'
      ? responseOrHandler
      : JSON.stringify(responseOrHandler);
  return () => serialized;
}

export class MockLLMClient implements LLMClient {
  readonly requests: LLMRequest[] = [];
  private readonly handlers: Partial<Record<PromptStage, StageHandler[]>> = {};

  constructor(initial?: Partial<Record<PromptStage, StageResponse | StageResponse[]>>) {
    if (initial) {
      for (const [stage, value] of Object.entries(initial) as Array<
        [PromptStage, StageResponse | StageResponse[]]
      >) {
        const items = Array.isArray(value) ? value : [value];
        this.handlers[stage] = items.map(toHandler);
      }
    }
  }

  enqueue(stage: PromptStage, responseOrHandler: StageResponse): this {
    this.handlers[stage] ??= [];
    this.handlers[stage]!.push(toHandler(responseOrHandler));
    return this;
  }

  async completeJSON(request: LLMRequest): Promise<string> {
    this.requests.push(request);
    const queue = this.handlers[request.stage];
    if (!queue || queue.length === 0) {
      throw new Error(`No mock LLM response configured for stage: ${request.stage}`);
    }
    const handler = queue.length > 1 ? queue.shift()! : queue[0];
    return handler(request);
  }
}
