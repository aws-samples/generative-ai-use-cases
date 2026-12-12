# S3 layout and retention

Where GenU stores files in S3, who writes and reads them, and when they are
deleted. Read this before adding a kind of user file, changing a key, or
changing a lifecycle rule. The tests named at the end check the rules below;
change them together with this file.

## Rules

1. **Every object a user creates is in the file bucket under
   `users/<sub>/`.** `<sub>` is the Cognito `sub` of the owner, URI-encoded
   (`userFilePrefix` in `file-keys.ts`). Authorization (`isOwnedFileKey`,
   `canAccessFile` in `chat-files.ts`), `fileExpirationDays` and the v5.6
   migration script (`packages/cdk/scripts/migrate-user-files`) all rely on
   this. Do not add a top-level prefix such as `transcriptions/<sub>/`: the
   migration script treats every key outside `users/` as a file of an earlier
   version, reports it as `unreferenced`, and its release note tells operators
   they may delete such files.
2. **The server picks every key.** A client never sends a key to write to. It
   asks for a signed URL and the server builds the key with the functions in
   this directory, using a server-made uuid and a sanitized file name.
3. **Each kind of file has its own directory below `users/<sub>/`**, so a
   check for one kind (for example `isOwnedTranscriptionAudioKey`) cannot be
   satisfied by another.
4. **Retention is the customer's choice.** User files are kept until the user
   deletes them, unless the operator sets `fileExpirationDays`. The only
   exception is a working copy that no route serves back and nobody can reach
   once its job ends (transcription audio). Do not add a fixed expiry to user
   data for security reasons; make it follow `fileExpirationDays`.
5. **Lifecycle rules cannot match below `users/<sub>/`.** S3 rule prefixes
   take no wildcards. A rule for one kind of user file matches an object tag
   that the upload must carry, signed into the upload URL so an upload
   without it fails.

## File bucket (`APIFileBucket…`)

| Key                                                   | Written by                                      | Read by                                 | Deleted                                                               |
| ----------------------------------------------------- | ----------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------- |
| `users/<sub>/attachments/<uuid>/<name>`               | Browser, signed URL from `POST /file/url`       | Owner; viewers of a shared chat; models | By the user, or `fileExpirationDays`                                  |
| `users/<sub>/videos/<job id>/output.mp4`              | `copyVideoJob` from the video bucket            | Owner; viewers of a shared chat         | By the user, or `fileExpirationDays`                                  |
| `users/<sub>/agent-outputs/<uuid>/<name>`             | Bedrock Agents (API), AgentCore runtimes        | Owner; viewers of a shared chat         | By the user, or `fileExpirationDays`                                  |
| `users/<sub>/transcriptions/audio/<uuid>/audio.<ext>` | Browser, signed URL from `POST /transcribe/url` | Transcribe (through the API's role)     | When the job ends; a tagged rule after 1 day                          |
| `users/<sub>/transcriptions/results/<job name>.json`  | Transcribe (`OutputKey` of the job)             | Owner, through `GET /transcribe/result` | With the job (`DELETE /transcribe/jobs`), or `fileExpirationDays`     |
| Keys outside `users/`                                 | Versions before v5.6                            | Not served                              | Moved by the migration script; the originals are left to the operator |

Notes:

- AgentCore runtimes write `agent-outputs` directly. The bucket policy grants
  their role only `users/*/agent-outputs/*` (`AGENT_OUTPUT_KEY_PATTERN` in
  `packages/cdk/consts.ts`). The Python runtime builds the same key in
  `packages/cdk/lambda-python/generic-agent-core-runtime/src/user_files.py`;
  keep it in step with `agentOutputKey`.
- Transcription audio carries the tag `genu-transcription-audio=true`
  (`TRANSCRIPTION_AUDIO_TAG`). The rule `ExpireTranscriptionAudio` matches
  `users/` and that tag. The result has no tag and follows
  `fileExpirationDays`.
- A transcript used to generate meeting minutes is also saved as chat
  messages in DynamoDB, which `fileExpirationDays` does not delete.

## Other buckets

| Bucket                                                  | Holds                                                        | Retention                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------- |
| Video bucket (`VideoTmpBucketStack`)                    | Videos Bedrock generates, before the copy to the file bucket | `fileExpirationDays`                                          |
| `TranscribeAudioBucket…`, `TranscribeTranscriptBucket…` | Transcription data of earlier versions. No longer written    | `fileExpirationDays`. Kept so an update does not delete them  |
| `AgentCoreFileBucket…` (`AgentCoreStack`)               | AgentCore output of earlier versions. No longer written      | Source of the migration script                                |
| `ResearchAgentFileBucket…`                              | Granted to the research runtime; not written by its code     | -                                                             |
| Agent bucket (Bedrock Agents)                           | API schemas deployed with the stack                          | Managed by the deployment                                     |
| RAG data source buckets                                 | Documents for Kendra or Knowledge Bases, by the operator     | Managed by the operator (`document-sources.ts` for downloads) |

## Tests that hold these rules

- `packages/cdk/test/lambda/transcriptionFileKeys.test.ts`: every key builder
  returns a key under `users/<sub>/` owned by that user, kinds do not share a
  directory, and the AgentCore grant stays `users/*/agent-outputs/*`.
- `packages/cdk/test/file-expiration.test.ts`: the lifecycle rules of every
  bucket, with and without `fileExpirationDays`.
- `packages/cdk/test/stateful-resources.test.ts`: no bucket is deleted or
  replaced.
