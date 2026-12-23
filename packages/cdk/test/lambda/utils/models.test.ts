import { ExtraData, Model, UnrecordedMessage } from 'generative-ai-use-cases';

const OPUS_5_5_IDS = [
  'global.anthropic.claude-opus-5-5',
  'us.anthropic.claude-opus-5-5',
  'eu.anthropic.claude-opus-5-5',
  'au.anthropic.claude-opus-5-5',
  'jp.anthropic.claude-opus-5-5',
];

// Claude Opus 5.6 is set up like Opus 5.5
const OPUS_IDS = [
  ...OPUS_5_5_IDS,
  'global.anthropic.claude-opus-5-6',
  'us.anthropic.claude-opus-5-6',
];

const messages: UnrecordedMessage[] = [
  { role: 'system', content: 'You are a helpful assistant.' },
  { role: 'user', content: 'Hello' },
];

const originalEnv = process.env;
beforeEach(() => {
  jest.resetModules();
  process.env = {
    ...originalEnv,
    // models.ts reads MODEL_IDS when it is imported
    MODEL_IDS: JSON.stringify(
      OPUS_IDS.map((modelId) => ({ modelId, region: 'us-east-1' }))
    ),
  };
});

afterAll(() => {
  process.env = originalEnv;
});

const createInput = async (model: Model, id: string) => {
  const { BEDROCK_TEXT_GEN_MODELS } =
    await import('../../../lambda/utils/models');
  const config = BEDROCK_TEXT_GEN_MODELS[model.modelId];
  return config.createConverseCommandInput(
    messages,
    id,
    model,
    config.defaultParams,
    config.usecaseParams
  );
};

describe('Claude Opus 5.5 and 5.6', () => {
  it.each(OPUS_IDS)('should be a supported text model: %s', async (id) => {
    const { BEDROCK_TEXT_MODELS } =
      await import('@generative-ai-use-cases/common');
    expect(BEDROCK_TEXT_MODELS).toContain(id);
  });

  it.each(OPUS_IDS)(
    'should keep adaptive thinking always on: %s',
    async (id) => {
      const { modelMetadata } = await import('@generative-ai-use-cases/common');
      // Opus 5.5 rejects thinking.type.disabled and thinks without a thinking field
      expect(modelMetadata[id].flags.adaptiveThinkingAlwaysOn).toBe(true);
    }
  );

  it.each(OPUS_IDS)(
    'should drop the /rag temperature and send no thinking: %s',
    async (modelId) => {
      const input = await createInput({ type: 'bedrock', modelId }, '/rag');
      expect(input.inferenceConfig).toEqual({ maxTokens: 128000 });
      expect(input.additionalModelRequestFields).toBeUndefined();
    }
  );

  it('should send adaptive thinking without temperature', async () => {
    const input = await createInput(
      {
        type: 'bedrock',
        modelId: 'global.anthropic.claude-opus-5-5',
        modelParameters: {
          reasoningConfig: {
            type: 'adaptive',
            budgetTokens: 0,
            effort: 'xhigh',
          },
        },
      },
      '/chat'
    );
    expect(input.inferenceConfig?.temperature).toBeUndefined();
    expect(input.inferenceConfig?.topP).toBeUndefined();
    expect(input.additionalModelRequestFields).toEqual({
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'xhigh' },
    });
  });

  it('should add a cache point in /chat', async () => {
    const input = await createInput(
      { type: 'bedrock', modelId: 'global.anthropic.claude-opus-5-5' },
      '/chat'
    );
    expect(input.system?.at(-1)).toEqual({ cachePoint: { type: 'default' } });
    expect(input.messages?.at(-1)?.content?.at(-1)).toEqual({
      cachePoint: { type: 'default' },
    });
  });
});

describe('Claude Fable', () => {
  it.each([
    'global.anthropic.claude-fable-5',
    'global.anthropic.claude-fable-5-1',
    'us.anthropic.claude-fable-5-1',
    'global.anthropic.claude-fable-5-2',
    'us.anthropic.claude-fable-5-2',
  ])('should add a cache point in /chat: %s', async (modelId) => {
    const input = await createInput({ type: 'bedrock', modelId }, '/chat');
    expect(input.system?.at(-1)).toEqual({ cachePoint: { type: 'default' } });
    expect(input.messages?.at(-1)?.content?.at(-1)).toEqual({
      cachePoint: { type: 'default' },
    });
  });
});

describe('document names', () => {
  it('gives files with the same name distinct names across turns', async () => {
    const { BEDROCK_TEXT_GEN_MODELS } =
      await import('../../../lambda/utils/models');
    const modelId = 'global.anthropic.claude-opus-5-5';
    const config = BEDROCK_TEXT_GEN_MODELS[modelId];
    const file = (data: string): ExtraData => ({
      type: 'file',
      name: 'report.txt',
      source: { type: 'base64', mediaType: 'text/plain', data },
    });
    const conversation: UnrecordedMessage[] = [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: 'first', extraData: [file('YQ==')] },
      { role: 'assistant', content: 'ok' },
      {
        role: 'user',
        content: 'updated',
        extraData: [file('Yg=='), file('Yw==')],
      },
    ];
    const input = config.createConverseCommandInput(
      conversation,
      '/chat',
      { type: 'bedrock', modelId },
      config.defaultParams,
      config.usecaseParams
    );
    const names = (input.messages ?? []).flatMap((m) =>
      (m.content ?? []).flatMap((c) => (c.document ? [c.document.name] : []))
    );
    expect(names).toEqual(['report', 'report (2)', 'report (3)']);
  });
});

describe('blank text', () => {
  const build = async (conversation: UnrecordedMessage[]) => {
    const { BEDROCK_TEXT_GEN_MODELS } =
      await import('../../../lambda/utils/models');
    const modelId = 'global.anthropic.claude-opus-5-5';
    const config = BEDROCK_TEXT_GEN_MODELS[modelId];
    return config.createConverseCommandInput(
      conversation,
      '/chat',
      { type: 'bedrock', modelId },
      config.defaultParams,
      config.usecaseParams
    );
  };
  const texts = (input: Awaited<ReturnType<typeof build>>) =>
    (input.messages ?? []).map((m) =>
      (m.content ?? []).flatMap((c) => (c.text !== undefined ? [c.text] : []))
    );

  // Bedrock rejects all of these: "text content blocks must be non-empty",
  // "... must contain non-whitespace text" (#1685)
  it('fills a blank reply and a blank message, and keeps the rest', async () => {
    const input = await build([
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: 'first' },
      { role: 'assistant', content: '' },
      { role: 'user', content: ' ' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: 'last' },
    ]);
    expect(texts(input)).toEqual([
      ['first'],
      ['(no response)'],
      ['(no text)'],
      ['ok'],
      ['last'],
    ]);
  });

  it('keeps a text block next to a document, as Bedrock requires', async () => {
    const input = await build([
      {
        role: 'user',
        content: '',
        extraData: [
          {
            type: 'file',
            name: 'a.txt',
            source: { type: 'base64', mediaType: 'text/plain', data: 'YQ==' },
          },
        ],
      },
    ]);
    const content = input.messages?.[0].content ?? [];
    // A cache point may follow; the document and its text come first
    expect(content.slice(0, 2).map((c) => Object.keys(c)[0])).toEqual([
      'document',
      'text',
    ]);
    expect(texts(input)).toEqual([['(no text)']]);
  });

  it('leaves out a blank system prompt', async () => {
    const input = await build([
      { role: 'system', content: '  ' },
      { role: 'user', content: 'Hello' },
    ]);
    expect(input.system).toEqual([]);
  });
});

describe('Amazon Ergo 1.0', () => {
  const ERGO_IDS = ['global.amazon.ergo-1.0', 'us.amazon.ergo-1.0'];

  it.each(ERGO_IDS)('should be a supported text model: %s', async (id) => {
    const { BEDROCK_TEXT_MODELS, modelMetadata, SUPPORTED_CACHE_FIELDS } =
      await import('@generative-ai-use-cases/common');
    expect(BEDROCK_TEXT_MODELS).toContain(id);
    expect(modelMetadata[id].displayName).toBe('Ergo 1.0');
    expect(modelMetadata[id].flags).toEqual({
      text: true,
      doc: false,
      image: false,
      video: false,
      noSamplingParams: true,
    });
    expect(SUPPORTED_CACHE_FIELDS['amazon.ergo-1.0']).toEqual([
      'messages',
      'system',
    ]);
  });

  it.each(ERGO_IDS)(
    'should build Converse input with 128K output limit and prompt caching: %s',
    async (modelId) => {
      const input = await createInput({ type: 'bedrock', modelId }, '/chat');
      // Ergo 1.0 rejects temperature and topP with a ValidationException.
      expect(input.inferenceConfig).toEqual({ maxTokens: 131072 });
      expect(input.additionalModelRequestFields).toBeUndefined();
    }
  );
});

describe('guardrail', () => {
  const build = async (conversation: UnrecordedMessage[]) => {
    const { BEDROCK_TEXT_GEN_MODELS } =
      await import('../../../lambda/utils/models');
    const modelId = 'global.anthropic.claude-opus-5-5';
    const config = BEDROCK_TEXT_GEN_MODELS[modelId];
    return config.createConverseCommandInput(
      conversation,
      '/chat',
      { type: 'bedrock', modelId },
      config.defaultParams,
      config.usecaseParams
    );
  };
  const kinds = (input: Awaited<ReturnType<typeof build>>) =>
    (input.messages ?? []).map((m) =>
      (m.content ?? []).map((c) => Object.keys(c)[0])
    );
  const chat: UnrecordedMessage[] = [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'Where is the AWS website?' },
    { role: 'assistant', content: 'https://aws.amazon.com/' },
    {
      role: 'user',
      content: 'Thanks',
      extraData: [
        {
          type: 'file',
          name: 'a.txt',
          source: { type: 'base64', mediaType: 'text/plain', data: 'YQ==' },
        },
      ],
    },
  ];

  // Without this, one earlier reply with a URL in it blocks every later message
  it('has Bedrock check the user text and not the replies', async () => {
    process.env.GUARDRAIL_IDENTIFIER = 'abc123';
    process.env.GUARDRAIL_VERSION = 'DRAFT';
    const input = await build(chat);
    expect(input.guardrailConfig).toMatchObject({
      guardrailIdentifier: 'abc123',
      guardrailVersion: 'DRAFT',
    });
    expect(kinds(input)).toEqual([
      ['guardContent', 'cachePoint'],
      ['text'],
      ['document', 'guardContent', 'cachePoint'],
    ]);
    expect(input.messages?.[2].content?.[1]).toEqual({
      guardContent: { text: { text: 'Thanks' } },
    });
  });

  // A blocked message stays in the history; it must not reach the model
  // unchecked on the next turn
  it('keeps checking an earlier user message that was blocked', async () => {
    process.env.GUARDRAIL_IDENTIFIER = 'abc123';
    process.env.GUARDRAIL_VERSION = 'DRAFT';
    const input = await build([
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: 'My email is taro@example.com.' },
      { role: 'assistant', content: 'Detected blocked input.' },
      { role: 'user', content: 'How many letters come before the @?' },
    ]);
    expect(input.messages?.[0].content?.[0]).toEqual({
      guardContent: { text: { text: 'My email is taro@example.com.' } },
    });
  });

  // guardContent takes only PNG and JPEG; Bedrock can't check GIF or WebP
  it('has Bedrock check the PNG and JPEG images of a user message', async () => {
    process.env.GUARDRAIL_IDENTIFIER = 'abc123';
    process.env.GUARDRAIL_VERSION = 'DRAFT';
    const image = (name: string, mediaType: string) => ({
      type: 'image' as const,
      name,
      source: { type: 'base64' as const, mediaType, data: 'YQ==' },
    });
    const input = await build([
      { role: 'system', content: 'You are a helpful assistant.' },
      {
        role: 'user',
        content: 'What is in these images?',
        extraData: [
          image('a.png', 'image/png'),
          image('b.jpg', 'image/jpeg'),
          image('c.gif', 'image/gif'),
          image('d.webp', 'image/webp'),
        ],
      },
    ]);
    const content = input.messages?.[0].content;
    expect(content?.map((block) => Object.keys(block)[0])).toEqual([
      'guardContent',
      'guardContent',
      'image',
      'image',
      'guardContent',
      'cachePoint',
    ]);
    expect(content?.[0]).toEqual({
      guardContent: {
        image: { format: 'png', source: { bytes: Buffer.from('a') } },
      },
    });
    expect(content?.[1]).toMatchObject({
      guardContent: { image: { format: 'jpeg' } },
    });
    expect(content?.[2]).toMatchObject({ image: { format: 'gif' } });
  });

  it('sends plain text without a guardrail', async () => {
    const input = await build(chat);
    expect(input.guardrailConfig).toBeUndefined();
    expect(kinds(input)).toEqual([
      ['text', 'cachePoint'],
      ['text'],
      ['document', 'text', 'cachePoint'],
    ]);
  });
});
