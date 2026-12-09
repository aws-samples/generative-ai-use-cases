import {
  isOwnedFileKey,
  isOwnedTranscribeAudioKey,
  transcribeAudioKey,
  transcribeAudioKeyFromUrl,
  transcribeRetentionDays,
} from '@generative-ai-use-cases/common';

describe('transcribeRetentionDays', () => {
  test.each([
    // Not set: the default week
    [undefined, 7],
    [null, 7],
    [0, 7],
    // Longer than a week does not extend it
    [90, 7],
    [7, 7],
    // Shorter wins, so a result and its list entry go together
    [3, 3],
    [1, 1],
  ])('fileExpirationDays %s keeps results for %s days', (input, expected) => {
    expect(transcribeRetentionDays(input)).toBe(expected);
  });
});

describe('transcribe audio keys', () => {
  test('places audio under the encoded sub', () => {
    expect(transcribeAudioKey('a#b', 'u1', '../x.mp3')).toBe(
      'a%23b/u1/audio.mp3'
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
    expect(transcribeAudioKey('alice', 'u1', name)).toBe(
      `alice/u1/${expected}`
    );
  });

  test.each([
    ['alice/u/audio.mp3', true],
    ['alice/', false],
    ['alice/../bob/audio.mp3', false],
    ['alicex/u/audio.mp3', false],
    ['bob/u/audio.mp3', false],
    ['/alice/u/audio.mp3', false],
    // A chat attachment is not transcription audio, even the caller's own.
    ['users/alice/attachments/u/a.mp3', false],
  ])('isOwnedTranscribeAudioKey(alice, %s) = %s', (key, expected) => {
    expect(isOwnedTranscribeAudioKey('alice', key)).toBe(expected);
  });

  test('transcription audio is not an owned user file', () => {
    expect(isOwnedFileKey('alice', 'alice/u/audio.mp3')).toBe(false);
  });

  test('takes the key only from the audio bucket', () => {
    expect(
      transcribeAudioKeyFromUrl(
        'https://audio.s3.us-east-1.amazonaws.com/alice/u/audio.mp3?X-Amz=1',
        'audio'
      )
    ).toBe('alice/u/audio.mp3');
    expect(
      transcribeAudioKeyFromUrl('s3://audio/alice/u/audio.mp3', 'audio')
    ).toBe('alice/u/audio.mp3');
    expect(
      transcribeAudioKeyFromUrl('s3://file-bucket/alice/u/audio.mp3', 'audio')
    ).toBeNull();
    expect(transcribeAudioKeyFromUrl('not a url', 'audio')).toBeNull();
  });
});
