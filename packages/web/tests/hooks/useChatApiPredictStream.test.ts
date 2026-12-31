import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { PredictRequest } from 'generative-ai-use-cases';

const { network } = vi.hoisted(() => ({
  network: { chunks: [] as Uint8Array[] },
}));

vi.mock('../../src/hooks/useHttp', () => ({ default: () => ({}) }));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: async () => ({
    tokens: { idToken: { toString: () => 'token' } },
  }),
}));
vi.mock('@aws-sdk/credential-provider-cognito-identity', () => ({
  fromCognitoIdentityPool: () => ({}),
}));
vi.mock('@aws-sdk/client-lambda', () => ({
  InvokeWithResponseStreamCommand: class {},
  LambdaClient: class {
    async send() {
      return {
        EventStream: (async function* () {
          for (const Payload of network.chunks) {
            yield { PayloadChunk: { Payload } };
          }
          yield { InvokeComplete: {} };
        })(),
      };
    }
  },
}));

import useChatApi from '../../src/hooks/useChatApi';

const request = {
  model: { type: 'bedrock', modelId: 'm' },
  messages: [{ role: 'user', content: 'q' }],
  id: '/writer',
} as PredictRequest;

// eslint-disable-next-line i18nhelper/no-jp-string
const text = 'é日本語😀';
// A 3-byte character in the text
const kanji = text[2];
const lines = [
  JSON.stringify({ text }) + '\n',
  JSON.stringify({ text: '', stopReason: 'end_turn' }) + '\n',
];
const bytes = new TextEncoder().encode(lines.join(''));

// The response cut into chunks at the given byte offsets
const cutAt = (...offsets: number[]) =>
  [0, ...offsets, bytes.length]
    .slice(1)
    .map((end, i, ends) => bytes.slice(i === 0 ? 0 : ends[i - 1], end));

const read = async (decode?: boolean) => {
  const { result } = renderHook(() => useChatApi());
  const out: (string | Uint8Array | undefined)[] = [];
  for await (const chunk of result.current.predictStream(request, decode)) {
    out.push(chunk);
  }
  return out;
};

// What the writer, the meeting minutes and the prompt generator do with
// each chunk: split it into lines and parse every line
const parse = (chunks: (string | Uint8Array | undefined)[]) =>
  chunks.flatMap((chunk) =>
    (chunk as string)
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line))
  );

const byteOf = (value: string) =>
  new TextEncoder().encode(lines[0].slice(0, lines[0].indexOf(value))).length;

describe('useChatApi predictStream decoding', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_APP_PREDICT_STREAM_FUNCTION_ARN', 'arn');
  });

  it('passes on the same lines when every chunk ends at a line end', async () => {
    network.chunks = cutAt(new TextEncoder().encode(lines[0]).length);
    expect(await read()).toEqual(lines);
  });

  it.each([
    ['inside a 2-byte character', byteOf('é') + 1],
    ['inside a 3-byte character', byteOf(kanji) + 2],
    ['inside a 4-byte character', byteOf('😀') + 3],
    ['inside a JSON line', byteOf('text')],
  ])('keeps the text whole when a chunk ends %s', async (_, offset) => {
    network.chunks = cutAt(offset);
    const chunks = await read();
    expect(chunks.join('')).toBe(lines.join(''));
    expect(parse(chunks)).toEqual([
      { text },
      { text: '', stopReason: 'end_turn' },
    ]);
  });

  it('keeps the text whole when every byte arrives on its own', async () => {
    network.chunks = Array.from(bytes, (byte) => new Uint8Array([byte]));
    const chunks = await read();
    expect(parse(chunks)).toEqual([
      { text },
      { text: '', stopReason: 'end_turn' },
    ]);
  });

  it('passes on a last line that has no line end', async () => {
    network.chunks = [
      new TextEncoder().encode(lines[0] + JSON.stringify({ text: 'end' })),
    ];
    expect(parse(await read())).toEqual([{ text }, { text: 'end' }]);
  });

  it('passes on the raw chunks unchanged when decode is false', async () => {
    network.chunks = cutAt(byteOf(kanji) + 2);
    expect(await read(false)).toEqual(network.chunks);
  });
});
