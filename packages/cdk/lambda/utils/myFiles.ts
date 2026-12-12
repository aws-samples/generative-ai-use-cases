import { ListObjectsV2Command, S3Client, _Object } from '@aws-sdk/client-s3';

/** The bucket of the users' own files (My Files). */
export const myFilesBucket = (): string => process.env.MY_FILES_BUCKET_NAME!;

/** Every page of objects under a prefix of the My Files bucket. */
export async function* listObjectPages(
  s3: S3Client,
  prefix: string
): AsyncGenerator<_Object[]> {
  let token: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: myFilesBucket(),
        Prefix: prefix,
        ContinuationToken: token,
      })
    );
    yield page.Contents ?? [];
    token = page.NextContinuationToken;
  } while (token);
}
