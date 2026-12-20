# S3 layout and retention

Where GenU stores files in S3, who writes and reads them, and when they are
deleted. Read this before adding a kind of file, changing a key, or changing a
lifecycle rule. The tests named at the end check the rules below; change them
together with this file.

## Rules

1. **The file bucket has two top-level prefixes, and only two.**
   - `users/<sub>/`: files a user owns. `<sub>` is the Cognito `sub` of the
     owner, URI-encoded (`userFilePrefix` in `file-keys.ts`). Authorization
     (`isOwnedFileKey`, `canAccessFile` in `chat-files.ts`) and
     `fileExpirationDays` rely on this.
   - `transient/<kind>/<sub>/`: working copies only the server uses. No route
     serves them back, and nobody needs them once their job ends. Each kind
     has its own prefix and its own lifecycle rule.

   Anything else in the bucket was stored by a version before v5.6. The v5.6
   migration script (`packages/cdk/scripts/migrate-user-files`) moves such
   keys and reports the rest as `unreferenced`, and the release note tells
   operators they may delete them. A new top-level prefix would be treated
   the same way, so add one only together with `isCurrentLayoutKey`.

2. **The server picks every key.** A client never sends a key to write to. It
   asks for a signed URL and the server builds the key with the functions in
   this directory, using a server-made uuid and a sanitized file name.
3. **Each kind of file has its own directory**, so a check for one kind (for
   example `isOwnedTranscriptionAudioKey`) cannot be satisfied by another.
4. **Retention of user files is the customer's choice.** They are kept until
   the user deletes them, unless the operator sets `fileExpirationDays`. Do
   not add a fixed expiry to user files for security reasons; make it follow
   `fileExpirationDays`. A fixed expiry belongs only to `transient/`.
5. **A lifecycle rule matches a prefix.** S3 rule prefixes take no wildcards,
   so a rule cannot target one kind of file below `users/<sub>/`. Data that
   needs its own expiry regardless of `fileExpirationDays` is a working copy
   and goes under `transient/`.

## File bucket (`APIFileBucket…`)

| Key                                                      | Written by                                      | Read by                                 | Deleted                                                               |
| -------------------------------------------------------- | ----------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------- |
| `users/<sub>/attachments/<uuid>/<name>`                  | Browser, signed URL from `POST /file/url`       | Owner; viewers of a shared chat; models | By the user, or `fileExpirationDays`                                  |
| `users/<sub>/videos/<job id>/output.mp4`                 | `copyVideoJob` from the video bucket            | Owner; viewers of a shared chat         | By the user, or `fileExpirationDays`                                  |
| `users/<sub>/agent-outputs/<uuid>/<name>`                | Bedrock Agents (API), AgentCore runtimes        | Owner; viewers of a shared chat         | By the user, or `fileExpirationDays`                                  |
| `users/<sub>/transcriptions/<job name>.json`             | Transcribe (`OutputKey` of the job)             | Owner, through `GET /transcribe/result` | With the job (`DELETE /transcribe/jobs`), or `fileExpirationDays`     |
| `transient/transcription-audio/<sub>/<uuid>/audio.<ext>` | Browser, signed URL from `POST /transcribe/url` | Transcribe (through the API's role)     | When the job ends; `ExpireTranscriptionAudio` after 1 day             |
| Keys outside `users/` and `transient/`                   | Versions before v5.6                            | Not served                              | Moved by the migration script; the originals are left to the operator |

Notes:

- AgentCore runtimes write `agent-outputs` directly. The bucket policy grants
  their role only `users/*/agent-outputs/*` (`AGENT_OUTPUT_KEY_PATTERN` in
  `packages/cdk/consts.ts`). The Python runtime builds the same key in
  `packages/cdk/lambda-python/generic-agent-core-runtime/src/user_files.py`;
  keep it in step with `agentOutputKey`.
- `fileExpirationDays` adds `ExpireUserFiles` on `users/`. Transcription audio
  expires after a day whether or not it is set. S3 runs lifecycle rules
  asynchronously from the next midnight UTC, so "a day" can be nearly two.
- Transcribe writes an empty `.write_access_check_file.temp` to the output
  location of a job, here `users/<sub>/transcriptions/`. It is overwritten,
  not added per job, is not listed by the app, and follows
  `fileExpirationDays` like the results next to it.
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

- `packages/cdk/test/lambda/transcriptionFileKeys.test.ts`: every user file
  key is under `users/<sub>/` and owned by that user, kinds do not share a
  directory, transcription audio is not a user file, and the AgentCore grant
  stays `users/*/agent-outputs/*`.
- `packages/cdk/test/file-expiration.test.ts`: the lifecycle rules of every
  bucket, with and without `fileExpirationDays`.
- `packages/cdk/test/scripts/migrateUserFiles.test.ts`: the migration script
  leaves `transient/` alone.
- `packages/cdk/test/stateful-resources.test.ts`: no bucket is deleted or
  replaced.
