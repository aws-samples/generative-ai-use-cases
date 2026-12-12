import {
  isNormalizedKey,
  parseS3ObjectUrl,
  sanitizeFileName,
  userFilePrefix,
} from './file-keys';

/**
 * Files of batch transcription jobs, in the file bucket under the user's
 * prefix (see README.md in this directory):
 *
 * - `users/<sub>/transcriptions/audio/<uuid>/audio.<ext>`: audio uploaded for
 *   a job. A working copy: the job deletes it when it ends, and a lifecycle
 *   rule on `TRANSCRIPTION_AUDIO_TAG` removes what that misses after a day.
 * - `users/<sub>/transcriptions/results/<job name>.json`: the Transcribe
 *   output. Kept like other user files, so `fileExpirationDays` applies.
 *
 * The audio key keeps only the extension of the uploaded name. Transcribe
 * reads the object through an `s3://` URI, where spaces and non-ASCII
 * characters in a meeting recording's file name are a risk. The name shown to
 * the user is stored with the job instead, and the extension tells Transcribe
 * the format.
 */

const TRANSCRIPTIONS = 'transcriptions';
const AUDIO = 'audio';
const RESULTS = 'results';

/**
 * Object tag on transcription audio. The lifecycle rule that deletes audio
 * after a day matches it, because a rule cannot match a path below the
 * per-user segment of `users/<sub>/`.
 */
export const TRANSCRIPTION_AUDIO_TAG = {
  key: 'genu-transcription-audio',
  value: 'true',
} as const;

/** `x-amz-tagging` value the browser sends with the audio upload */
export const TRANSCRIPTION_AUDIO_TAGGING = `${TRANSCRIPTION_AUDIO_TAG.key}=${TRANSCRIPTION_AUDIO_TAG.value}`;

/** Days after which a lifecycle rule deletes transcription audio */
export const TRANSCRIPTION_AUDIO_EXPIRATION_DAYS = 1;

/** `users/<encoded sub>/transcriptions/audio/` */
const transcriptionAudioPrefix = (userId: string): string =>
  `${userFilePrefix(userId)}${TRANSCRIPTIONS}/${AUDIO}/`;

/** Key for audio uploaded for a transcription job. `uuid` is server-made. */
export const transcriptionAudioKey = (
  userId: string,
  uuid: string,
  fileName: string
): string => {
  const extension = /\.([A-Za-z0-9]{1,5})$/.exec(sanitizeFileName(fileName));
  return `${transcriptionAudioPrefix(userId)}${uuid}/audio${
    extension ? `.${extension[1].toLowerCase()}` : ''
  }`;
};

/** Key Transcribe writes the result of a job to (its `OutputKey`) */
export const transcriptionResultKey = (
  userId: string,
  jobName: string
): string =>
  `${userFilePrefix(userId)}${TRANSCRIPTIONS}/${RESULTS}/${jobName}.json`;

/** True when `key` is transcription audio under the user's own prefix. */
export const isOwnedTranscriptionAudioKey = (
  userId: string,
  key: string
): boolean =>
  isNormalizedKey(key) &&
  key.startsWith(transcriptionAudioPrefix(userId)) &&
  key.length > transcriptionAudioPrefix(userId).length;

/** Key of an S3 URL in the given bucket, or null when it points elsewhere. */
export const objectKeyInBucket = (
  url: string,
  bucket: string
): string | null => {
  const location = parseS3ObjectUrl(url);
  return location && location.bucket === bucket ? location.key : null;
};
