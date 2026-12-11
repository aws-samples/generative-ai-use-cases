import * as cdk from 'aws-cdk-lib';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';
import { processedStackInputSchema } from '../lib/stack-input';
import { stackInput } from './stack-input.fixture';

type Resource = { Type: string; Properties?: Record<string, unknown> };
type Statement = { Action: string | string[]; Resource: unknown };

// implicitFilters is set in code, so each case loads the stacks with its own
// value of it
const synth = (
  filters: { key: string; type: string; description: string }[],
  input: Partial<typeof stackInput> = {}
) => {
  let resources: Record<string, Record<string, Resource>> = {};
  jest.isolateModules(() => {
    jest.doMock('@generative-ai-use-cases/common', () => ({
      ...jest.requireActual('@generative-ai-use-cases/common'),
      implicitFilters: filters,
    }));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createStacks } = require('../lib/create-stacks');
    const app = new cdk.App({
      context: {
        [BUNDLING_STACKS]: [],
        [DISABLE_ASSET_STAGING_CONTEXT]: true,
      },
    });
    createStacks(
      app,
      processedStackInputSchema.parse({
        ...stackInput,
        ragKnowledgeBaseEnabled: true,
        ragKnowledgeBaseId: null,
        ragKnowledgeBaseAdvancedParsing: false,
        ...input,
      })
    );
    resources = Object.fromEntries(
      app
        .synth()
        .stacks.map((s) => [
          s.stackName,
          s.template.Resources as Record<string, Resource>,
        ])
    );
  });
  return resources;
};

const stackResources = (
  stacks: Record<string, Record<string, Resource>>,
  prefix: string
) =>
  Object.values(
    Object.entries(stacks).find(([name]) => name.startsWith(prefix))![1]
  );

// What the Knowledge Base role may do with Bedrock
const knowledgeBaseRoleStatements = (resources: Resource[]) =>
  resources
    .filter(
      (r) =>
        r.Type === 'AWS::IAM::Policy' &&
        JSON.stringify(r.Properties?.Roles).includes('KnowledgeBaseRole')
    )
    .flatMap(
      (p) =>
        (p.Properties?.PolicyDocument as { Statement: Statement[] }).Statement
    );

const mayGetInferenceProfile = (statements: Statement[]) =>
  statements
    .filter((s) => [s.Action].flat().includes('bedrock:GetInferenceProfile'))
    .map((s) => JSON.stringify(s.Resource));

const yearFilter = [
  { key: 'year', type: 'NUMBER', description: 'Filter by year' },
];

describe('the model of implicit filters (#1933)', () => {
  test('is passed to the RAG chat as an inference profile ARN', () => {
    const resources = stackResources(
      synth(yearFilter),
      'GenerativeAiUseCasesStack'
    );
    const arns = resources
      .filter((r) => r.Type === 'AWS::Lambda::Function')
      .map(
        (r) =>
          (
            r.Properties?.Environment as
              | { Variables?: Record<string, unknown> }
              | undefined
          )?.Variables?.IMPLICIT_FILTER_MODEL_ARN
      )
      .filter((v) => v !== undefined);

    expect(arns.length).toBeGreaterThan(0);
    for (const arn of arns) {
      expect(JSON.stringify(arn)).toContain(
        'inference-profile/global.anthropic.claude-sonnet-5-5'
      );
    }
  });

  test('may be looked up by the Knowledge Base role when implicitFilters is set', () => {
    const statements = knowledgeBaseRoleStatements(
      stackResources(synth(yearFilter), 'RagKnowledgeBaseStack')
    );

    expect(mayGetInferenceProfile(statements)).toEqual([
      expect.stringContaining(
        'inference-profile/global.anthropic.claude-sonnet-5-5'
      ),
    ]);
  });

  test('gives the Knowledge Base role nothing when implicitFilters is empty', () => {
    const statements = knowledgeBaseRoleStatements(
      stackResources(synth([]), 'RagKnowledgeBaseStack')
    );

    expect(mayGetInferenceProfile(statements)).toEqual([]);
  });

  test('follows ragKnowledgeBaseImplicitFilterModelId', () => {
    const statements = knowledgeBaseRoleStatements(
      stackResources(
        synth(yearFilter, {
          ragKnowledgeBaseImplicitFilterModelId:
            'global.anthropic.claude-haiku-4-5-20251001-v1:0',
        }),
        'RagKnowledgeBaseStack'
      )
    );

    expect(mayGetInferenceProfile(statements)).toEqual([
      expect.stringContaining(
        'inference-profile/global.anthropic.claude-haiku-4-5-20251001-v1:0'
      ),
    ]);
  });
});
