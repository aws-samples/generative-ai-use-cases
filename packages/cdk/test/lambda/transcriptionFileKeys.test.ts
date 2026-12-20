import {
  agentOutputKey,
  attachmentKey,
  isCurrentLayoutKey,
  isOwnedFileKey,
  isOwnedTranscriptionAudioKey,
  objectKeyInBucket,
  transcriptionAudioKey,
  transcriptionResultKey,
  userFileOwner,
  videoOutputKey,
} from '@generative-ai-use-cases/common';
import { AGENT_OUTPUT_KEY_PATTERN } from '../../consts';

describe('transcription file keys', () => {
  test('places audio under transient/ and the result under the user prefix', () => {
    expect(transcriptionAudioKey('a#b', 'u1', '../x.mp3')).toBe(
      'transient/transcription-audio/a%23b/u1/audio.mp3'
    );
    expect(transcriptionResultKey('a#b', 'job-1')).toBe(
      'users/a%23b/transcriptions/job-1.json'
    );
  });

  test.each([
    // Non-ASCII name with spaces, as a meeting recording often has.
    ['r\u00e9union 2026-12-07.MP3', 'audio.mp3'],
    ['no-extension', 'audio'],
    ['weird.ext/../../x.m4a', 'audio.m4a'],
    ['a.toolongext', 'audio'],
    ['a.mp3 ', 'audio.mp3'],
  ])('keeps only a safe extension of %j', (name, expected) => {
    expect(transcriptionAudioKey('alice', 'u1', name)).toBe(
      `transient/transcription-audio/alice/u1/${expected}`
    );
  });

  test.each([
    ['transient/transcription-audio/alice/u/audio.mp3', true],
    ['transient/transcription-audio/alice/', false],
    ['transient/transcription-audio/alice/../bob/a.mp3', false],
    ['transient/transcription-audio/bob/u/audio.mp3', false],
    ['transient/transcription-audio/alicex/u/audio.mp3', false],
    // The caller's own user files are not transcription audio
    ['users/alice/attachments/u/a.mp3', false],
    ['users/alice/transcriptions/job.json', false],
    // The layout of the transcription buckets of earlier versions
    ['alice/u/audio.mp3', false],
  ])('isOwnedTranscriptionAudioKey(alice, %s) = %s', (key, expected) => {
    expect(isOwnedTranscriptionAudioKey('alice', key)).toBe(expected);
  });

  test('audio is not a user file, so file routes never serve or delete it', () => {
    const audio = transcriptionAudioKey('alice', 'u1', 'a.mp3');
    expect(isOwnedFileKey('alice', audio)).toBe(false);
    expect(userFileOwner(audio)).toBeNull();
    expect(isCurrentLayoutKey(audio)).toBe(true);
  });

  test('takes the key only from the given bucket', () => {
    expect(
      objectKeyInBucket(
        'https://files.s3.us-east-1.amazonaws.com/users/alice/x?X-Amz=1',
        'files'
      )
    ).toBe('users/alice/x');
    expect(objectKeyInBucket('s3://files/users/alice/x', 'files')).toBe(
      'users/alice/x'
    );
    expect(objectKeyInBucket('s3://other/users/alice/x', 'files')).toBeNull();
    expect(objectKeyInBucket('not a url', 'files')).toBeNull();
  });
});

// Every file a user owns lives under `users/<sub>/`: authorization,
// `fileExpirationDays` and the migration script of v5.6 all rely on it
// (packages/common/src/storage/README.md). A new kind of user file must be
// added here.
describe('user file layout', () => {
  test('AgentCore runtimes may write only agent output files', () => {
    // The resource policy of the file bucket grants this pattern to the
    // runtime role. Widening it would let an agent reach every user file.
    expect(AGENT_OUTPUT_KEY_PATTERN).toBe('users/*/agent-outputs/*');
  });

  const user = 'a#b';
  const keys = {
    attachment: attachmentKey(user, 'u1', 'a.pdf'),
    video: videoOutputKey(user, 'job-1'),
    agentOutput: agentOutputKey(user, 'u1', 'a.csv'),
    transcriptionResult: transcriptionResultKey(user, 'job-1'),
  };

  test.each(Object.entries(keys))(
    '%s is owned by its user and nobody else',
    (_kind, key) => {
      expect(key.startsWith('users/a%23b/')).toBe(true);
      expect(userFileOwner(key)).toBe(user);
      expect(isOwnedFileKey(user, key)).toBe(true);
      expect(isOwnedFileKey('a', key)).toBe(false);
    }
  );

  test('each kind has its own directory', () => {
    const directories = Object.values(keys).map((key) => key.split('/')[2]);
    expect(new Set(directories).size).toBe(directories.length);
  });
});
