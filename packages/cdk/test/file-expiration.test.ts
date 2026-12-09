import * as cdk from 'aws-cdk-lib';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';
import { processedStackInputSchema } from '../lib/stack-input';
import { createStacks } from '../lib/create-stacks';
import { stackInput } from './stack-input.fixture';

type Rule = { Prefix?: string; ExpirationInDays?: number; Status: string };

// The lifecycle rules of every bucket, by "<stack>/<logical id>"
const lifecycleRules = (fileExpirationDays?: number) => {
  const app = new cdk.App({
    context: {
      [BUNDLING_STACKS]: [],
      [DISABLE_ASSET_STAGING_CONTEXT]: true,
    },
  });
  createStacks(
    app,
    processedStackInputSchema.parse({ ...stackInput, fileExpirationDays })
  );
  const rules: Record<string, Rule[]> = {};
  for (const stack of app.synth().stacks) {
    for (const [id, r] of Object.entries(
      (stack.template.Resources ?? {}) as Record<
        string,
        { Type: string; Properties?: Record<string, unknown> }
      >
    )) {
      if (r.Type !== 'AWS::S3::Bucket') continue;
      const config = r.Properties?.LifecycleConfiguration as
        | { Rules: Rule[] }
        | undefined;
      rules[`${stack.stackName}/${id}`] = config?.Rules ?? [];
    }
  }
  return rules;
};

const find = (rules: Record<string, Rule[]>, pattern: RegExp) => {
  const keys = Object.keys(rules).filter((k) => pattern.test(k));
  expect(keys).toHaveLength(1);
  return rules[keys[0]];
};

describe('fileExpirationDays (#1213)', () => {
  test('deletes nothing unless it is set, except transcription data', () => {
    const rules = lifecycleRules();
    for (const pattern of [/APIFileBucket/, /VideoTmpBucketStack.*\/Bucket/]) {
      expect(find(rules, pattern)).toEqual([]);
    }
    // Audio is deleted after a day and transcripts after a week, as the job
    // list does: the job records are the only way to reach a result again.
    expect(find(rules, /TranscribeAudioBucket/)).toEqual([
      { Id: 'ExpireTranscribeAudio', ExpirationInDays: 1, Status: 'Enabled' },
    ]);
    expect(find(rules, /TranscribeTranscriptBucket/)).toEqual([
      { Id: 'ExpireTranscript', ExpirationInDays: 7, Status: 'Enabled' },
    ]);
  });

  test("expires the users' files, and only those, in the file bucket", () => {
    expect(find(lifecycleRules(30), /APIFileBucket/)).toEqual([
      {
        Id: 'ExpireUserFiles',
        Prefix: 'users/',
        ExpirationInDays: 30,
        Status: 'Enabled',
      },
    ]);
  });

  test('expires the transcription and generated video buckets as a whole', () => {
    const rules = lifecycleRules(30);
    expect(find(rules, /VideoTmpBucketStack.*\/Bucket/)).toEqual([
      { Id: 'ExpireFiles', ExpirationInDays: 30, Status: 'Enabled' },
    ]);
    // The fixed transcription rules stay; the earliest rule wins
    for (const pattern of [
      /TranscribeAudioBucket/,
      /TranscribeTranscriptBucket/,
    ]) {
      expect(find(rules, pattern)).toContainEqual({
        Id: 'ExpireFiles',
        ExpirationInDays: 30,
        Status: 'Enabled',
      });
    }
  });

  test('keeps the transcript for fileExpirationDays when that is under 7', () => {
    // The result bucket and the job record (see the API handler's
    // TRANSCRIBE_RETENTION_DAYS) use the same number of days, so a result is
    // never gone while its entry is still listed
    const rules = lifecycleRules(3);
    expect(find(rules, /TranscribeTranscriptBucket/)).toContainEqual({
      Id: 'ExpireTranscript',
      ExpirationInDays: 3,
      Status: 'Enabled',
    });
    expect(find(rules, /TranscribeAudioBucket/)).toContainEqual({
      Id: 'ExpireTranscribeAudio',
      ExpirationInDays: 1,
      Status: 'Enabled',
    });
  });

  test('takes whole days of at least one', () => {
    for (const days of [0, 1.5]) {
      expect(
        processedStackInputSchema.safeParse({
          ...stackInput,
          fileExpirationDays: days,
        }).success
      ).toBe(false);
    }
  });
});
