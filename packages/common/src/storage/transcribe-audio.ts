import {
  isNormalizedKey,
  parseS3ObjectUrl,
  sanitizeFileName,
} from './file-keys';

/**
 * Key layout for audio uploaded for a transcription job.
 *
 * The audio goes to the transcription audio bucket, not the file bucket, as
 * `<encoded sub>/<uuid>/audio.<ext>`. The bucket expires its objects after a
 * day and no route serves them back; the job deletes the audio when it ends.
 *
 * `<sub>` is the caller's Cognito `sub`, URI-encoded like the owner segment of
 * `users/<sub>/` keys in the file bucket.
 *
 * The key keeps only the extension of the uploaded name. Transcribe reads the
 * object through an `s3://` URI, where spaces and non-ASCII characters in a
 * meeting recording's file name are a risk. The name shown to the user is
 * stored with the job instead, and the extension tells Transcribe the format.
 */

/** `<encoded sub>/` */
export const transcribeAudioPrefix = (userId: string): string =>
  `${encodeURIComponent(userId)}/`;

/** Key for audio uploaded for a transcription job. `uuid` is server-made. */
export const transcribeAudioKey = (
  userId: string,
  uuid: string,
  fileName: string
): string => {
  const extension = /\.([A-Za-z0-9]{1,5})$/.exec(sanitizeFileName(fileName));
  return `${transcribeAudioPrefix(userId)}${uuid}/audio${
    extension ? `.${extension[1].toLowerCase()}` : ''
  }`;
};

/** True when `key` is a normalized audio key under the user's own prefix. */
export const isOwnedTranscribeAudioKey = (
  userId: string,
  key: string
): boolean =>
  isNormalizedKey(key) &&
  key.startsWith(transcribeAudioPrefix(userId)) &&
  key.length > transcribeAudioPrefix(userId).length;

/** Key of an S3 URL in the audio bucket, or null when it points elsewhere. */
export const transcribeAudioKeyFromUrl = (
  url: string,
  audioBucket: string
): string | null => {
  const location = parseS3ObjectUrl(url);
  return location && location.bucket === audioBucket ? location.key : null;
};

/** Days a transcription result is kept when `fileExpirationDays` is not set. */
export const DEFAULT_TRANSCRIBE_RETENTION_DAYS = 7;

/**
 * Days a transcription result and its job list entry are kept.
 *
 * One value feeds both the lifecycle rule of the result bucket and the
 * time-to-live of the job record. With two separate values, a shorter
 * `fileExpirationDays` would delete the result while the list still offered it.
 */
export const transcribeRetentionDays = (
  fileExpirationDays?: number | null
): number =>
  fileExpirationDays
    ? Math.min(DEFAULT_TRANSCRIBE_RETENTION_DAYS, fileExpirationDays)
    : DEFAULT_TRANSCRIBE_RETENTION_DAYS;
