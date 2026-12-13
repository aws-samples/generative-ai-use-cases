import {
  isNormalizedKey,
  parseS3ObjectUrl,
  sanitizeFileName,
  TRANSIENT_FILE_PREFIX,
  userFilePrefix,
} from './file-keys';

/**
 * Files of batch transcription jobs in the file bucket (see README.md in this
 * directory):
 *
 * - `transient/transcription-audio/<sub>/<uuid>/audio.<ext>`: audio uploaded
 *   for a job. A working copy that no route serves back: the job deletes it
 *   when it ends, and a lifecycle rule on this prefix removes what that
 *   misses after a day.
 * - `users/<sub>/transcriptions/<job name>.json`: the Transcribe output, a
 *   user file. Kept like other user files, so `fileExpirationDays` applies.
 *
 * The audio key keeps only the extension of the uploaded name. Transcribe
 * reads the object through an `s3://` URI, where spaces and non-ASCII
 * characters in a meeting recording's file name are a risk. The name shown to
 * the user is stored with the job instead, and the extension tells Transcribe
 * the format.
 */

/** Prefix of transcription audio. Its lifecycle rule matches this. */
export const TRANSCRIPTION_AUDIO_PREFIX = `${TRANSIENT_FILE_PREFIX}transcription-audio/`;

/** Days after which a lifecycle rule deletes transcription audio */
export const TRANSCRIPTION_AUDIO_EXPIRATION_DAYS = 1;

const TRANSCRIPTIONS = 'transcriptions';

/** `transient/transcription-audio/<encoded sub>/` */
const transcriptionAudioPrefix = (userId: string): string =>
  `${TRANSCRIPTION_AUDIO_PREFIX}${encodeURIComponent(userId)}/`;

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
): string => `${userFilePrefix(userId)}${TRANSCRIPTIONS}/${jobName}.json`;

/** True when `key` is transcription audio uploaded by the user. */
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
