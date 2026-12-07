import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInitialState } from '../lib/conversation-state.ts';
import { processTurn } from '../lib/intervention-engine.ts';
import {
  createLLMClientFromEnv,
  type LLMClient,
  type LLMRequest,
} from '../lib/llm-provider.ts';
import type { ParticipantMessage } from '../lib/schemas.ts';

interface ScriptFile {
  topic?: string;
  turns: ParticipantMessage[];
}

const DEFAULT_SCRIPT: ScriptFile = {
  topic: 'Loan prepayment vs. investing',
  turns: [
    {
      participantId: 'maya',
      participantName: 'Maya',
      content:
        'I want to put our extra cash toward paying off our 6.5% mortgage early. Knowing we owe nothing to anyone feels worth way more than chasing stock returns.',
    },
    {
      participantId: 'liam',
      participantName: 'Liam',
      content:
        'I get wanting peace of mind, but index funds average 9% over the long run, so paying down a 6.5% loan basically guarantees we lose money.',
    },
    {
      participantId: 'maya',
      participantName: 'Maya',
      content:
        'Still, 6.5% guaranteed after tax is hard to beat, and if either of us loses a job we would be stuck with a lower emergency buffer either way—actually wait, paying the mortgage ties up cash too.',
    },
    {
      participantId: 'liam',
      participantName: 'Liam',
      content:
        'Right, liquidity matters if something unexpected happens. What if we keep a solid emergency fund first and split whatever is left between prepayment and index funds?',
    },
  ],
};

function createDemoMockLLM(): LLMClient {
  let turn = 0;

  return {
    async completeJSON(request: LLMRequest): Promise<string> {
      if (request.stage === 'state_update') {
        turn += 1;
        if (turn === 1) {
          return JSON.stringify({
            topic: 'Loan prepayment vs. investing',
            participants: [
              {
                id: 'maya',
                name: 'Maya',
                position: 'Prioritize prepaying the 6.5% mortgage',
                motivations: ['Debt freedom', 'Emotional peace of mind'],
                concerns: ['Market uncertainty'],
              },
            ],
            assumptions: [],
            sharedInterests: ['Financial security'],
            disagreements: [],
            unresolvedQuestions: ['How much emergency liquidity do both want before extra allocation?'],
            newArgumentSummary: 'Maya prefers prepaying the 6.5% loan for debt-free peace of mind.',
          });
        }
        if (turn === 2) {
          return JSON.stringify({
            topic: 'Loan prepayment vs. investing',
            participants: [
              {
                id: 'maya',
                name: 'Maya',
                position: 'Prioritize prepaying the 6.5% mortgage',
                motivations: ['Debt freedom', 'Emotional peace of mind'],
                concerns: ['Market uncertainty'],
              },
              {
                id: 'liam',
                name: 'Liam',
                position: 'Invest surplus cash in index funds',
                motivations: ['Maximizing expected long-term return'],
                concerns: ['Opportunity cost of locking money in 6.5% debt payoff'],
              },
            ],
            assumptions: [
              {
                id: 'a1',
                participantId: 'liam',
                statement: 'Index funds reliably return 9% and therefore beat 6.5% risk-free.',
                supported: false,
                note: 'Ignores volatility, sequence risk, and after-tax equivalence.',
              },
            ],
            sharedInterests: ['Growing household financial security'],
            disagreements: [
              {
                id: 'd1',
                topic: 'Guaranteed 6.5% payoff vs. expected 9% market return',
                participantIds: ['maya', 'liam'],
                summary: 'Maya values certainty and zero debt; Liam favors higher expected returns.',
                underlyingTension: 'Risk-adjusted certainty vs. expected return maximization',
                status: 'open',
              },
            ],
            unresolvedQuestions: ['How do you weigh certainty and liquidity against expected return?'],
            newArgumentSummary:
              'Liam argues 9% average index fund returns beat a 6.5% mortgage payoff.',
          });
        }
        if (turn === 3) {
          return JSON.stringify({
            topic: 'Loan prepayment vs. investing',
            participants: [
              {
                id: 'maya',
                name: 'Maya',
                position: 'Values guaranteed 6.5% after-tax return, while noticing liquidity tradeoff',
                motivations: ['Guaranteed savings', 'Emergency readiness'],
                concerns: ['Illiquidity if extra cash goes into home equity'],
              },
              {
                id: 'liam',
                name: 'Liam',
                position: 'Invest surplus cash in index funds',
                motivations: ['Maximizing expected long-term return'],
                concerns: ['Opportunity cost'],
              },
            ],
            assumptions: [
              {
                id: 'a1',
                participantId: 'liam',
                statement: 'Index funds reliably return 9% and therefore beat 6.5% risk-free.',
                supported: false,
              },
            ],
            sharedInterests: ['Maintaining a resilient emergency buffer'],
            disagreements: [
              {
                id: 'd1',
                topic: 'Prepayment vs. investing',
                participantIds: ['maya', 'liam'],
                summary: 'Both care about safety and liquidity alongside return.',
                underlyingTension: 'Certainty vs. expected upside, bounded by liquidity needs',
                status: 'clarified',
              },
            ],
            unresolvedQuestions: ['What minimum liquid buffer feels safe to both?'],
            newArgumentSummary: 'Maya notes 6.5% after tax is guaranteed, and also flags liquidity.',
          });
        }
        return JSON.stringify({
          topic: 'Loan prepayment vs. investing',
          participants: [
            {
              id: 'maya',
              name: 'Maya',
              position: 'Values guaranteed 6.5% after-tax return and liquidity',
              motivations: ['Guaranteed savings', 'Emergency readiness'],
              concerns: ['Illiquidity'],
            },
            {
              id: 'liam',
              name: 'Liam',
              position: 'Open to splitting surplus after securing an emergency fund',
              motivations: ['Long-term growth', 'Shared resilience'],
              concerns: ['Unexpected emergencies'],
            },
          ],
          assumptions: [],
          sharedInterests: ['Funding an emergency buffer first', 'Balancing certainty and growth'],
          disagreements: [
            {
              id: 'd1',
              topic: 'Allocation split after emergency fund',
              participantIds: ['maya', 'liam'],
              summary: 'Both agree on liquidity first and a split approach.',
              status: 'resolved',
            },
          ],
          unresolvedQuestions: ['What exact split ratio feels fair?'],
          newArgumentSummary: 'Liam proposes an emergency fund first, then splitting remaining surplus.',
        });
      }

      if (request.stage === 'should_speak') {
        if (turn === 1) {
          return JSON.stringify({
            shouldSpeak: false,
            reason: 'Only one participant has spoken so far; listening to let the other respond.',
            confidence: 0.9,
          });
        }
        if (turn === 2) {
          return JSON.stringify({
            shouldSpeak: true,
            reason: 'Liam equates a volatile 9% average return directly with a guaranteed 6.5% return.',
            confidence: 0.85,
          });
        }
        if (turn === 3) {
          return JSON.stringify({
            shouldSpeak: false,
            reason: 'Maya just surfaced the liquidity nuance herself; let them continue.',
            confidence: 0.82,
          });
        }
        return JSON.stringify({
          shouldSpeak: true,
          reason: 'Both participants have converged on liquidity-first plus a hybrid split.',
          confidence: 0.88,
        });
      }

      if (request.stage === 'select_action') {
        if (turn === 2) {
          return JSON.stringify({
            action: 'CHALLENGE',
            reason: 'Compare guaranteed after-tax payoff against risky pre-tax market averages.',
            confidence: 0.84,
            targetParticipant: 'liam',
          });
        }
        return JSON.stringify({
          action: 'CONVERGE',
          reason: 'Name their shared priority on emergency liquidity and suggest defining the split.',
          confidence: 0.87,
        });
      }

      if (turn === 2) {
        return JSON.stringify({
          spokenContribution:
            'A 9% market average comes with volatility and taxes, whereas paying off a 6.5% loan is guaranteed—what risk-free return would make the market gamble feel worth it to you both?',
        });
      }
      return JSON.stringify({
        spokenContribution:
          'You both seem aligned on protecting your emergency buffer first before putting extra cash to work. What split between loan prepayment and index funds would let each of you sleep well?',
      });
    },
  };
}

function parseArgs(argv: string[]): { filePath?: string; forceMock: boolean } {
  let filePath: string | undefined;
  let forceMock = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--mock') {
      forceMock = true;
    } else if (argv[i] === '--file' && argv[i + 1]) {
      filePath = argv[i + 1];
      i += 1;
    }
  }
  return { filePath, forceMock };
}

async function main(): Promise<void> {
  const { filePath, forceMock } = parseArgs(process.argv.slice(2));
  const script: ScriptFile = filePath
    ? (JSON.parse(readFileSync(resolve(filePath), 'utf8')) as ScriptFile)
    : DEFAULT_SCRIPT;

  let llm: LLMClient;
  let modeLabel: string;
  if (forceMock || (!process.env.FAIRTALK_LLM_API_KEY && !process.env.OPENAI_API_KEY)) {
    llm = createDemoMockLLM();
    modeLabel = 'mock (deterministic demo)';
  } else {
    llm = createLLMClientFromEnv();
    modeLabel = 'live LLM provider';
  }

  console.log(`FairTalk v0.1 CLI — mode: ${modeLabel}`);
  console.log(`Topic: ${script.topic ?? 'General discussion'}\n`);

  let state = createInitialState({
    conversationId: 'cli-session',
    topic: script.topic,
  });

  for (const turn of script.turns) {
    const label = turn.participantName ?? turn.participantId;
    console.log(`[${label}]: ${turn.content}`);

    const result = await processTurn(state, turn, { llm });
    state = result.state;

    if (result.decision.action === 'LISTEN') {
      console.log(
        `  -> FairTalk [LISTEN | conf=${result.decision.confidence.toFixed(2)}]: (${result.decision.reason})`,
      );
    } else {
      console.log(
        `  -> FairTalk [${result.decision.action} | conf=${result.decision.confidence.toFixed(2)}${
          result.decision.targetParticipant ? ` | target=${result.decision.targetParticipant}` : ''
        }]: ${result.decision.spokenContribution}`,
      );
    }
    if (result.diagnostics.errors.length > 0) {
      console.log(`     [diagnostics]: ${result.diagnostics.errors.join('; ')}`);
    }
    console.log('');
  }

  console.log('--- Compact Conversation State ---');
  console.log(JSON.stringify(state, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
