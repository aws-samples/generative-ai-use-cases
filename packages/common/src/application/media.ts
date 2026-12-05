// Document
// https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_DocumentBlock.html
export const DocumentMimeType = {
  PDF: 'application/pdf',
  CSV: 'text/csv',
  DOC: 'application/msword',
  DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  XLS: 'application/vnd.ms-excel',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  HTML: 'text/html',
  TXT: 'text/plain',
  MD: 'text/markdown',
} as const;
export type DocumentMimeType =
  (typeof DocumentMimeType)[keyof typeof DocumentMimeType];

export const documentMimeTypeToExtensions: Record<DocumentMimeType, string[]> =
  {
    [DocumentMimeType.PDF]: ['pdf'],
    [DocumentMimeType.CSV]: ['csv'],
    [DocumentMimeType.DOC]: ['doc'],
    [DocumentMimeType.DOCX]: ['docx'],
    [DocumentMimeType.XLS]: ['xls'],
    [DocumentMimeType.XLSX]: ['xlsx'],
    [DocumentMimeType.HTML]: ['html'],
    [DocumentMimeType.TXT]: ['txt'],
    [DocumentMimeType.MD]: ['md'],
  };

// Image
// https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ImageBlock.html
export const ImageMimeType = {
  PNG: 'image/png',
  JPEG: 'image/jpeg',
  GIF: 'image/gif',
  WEBP: 'image/webp',
} as const;
export type ImageMimeType = (typeof ImageMimeType)[keyof typeof ImageMimeType];

export const imageMimeTypeToExtensions: Record<ImageMimeType, string[]> = {
  [ImageMimeType.PNG]: ['png'],
  [ImageMimeType.JPEG]: ['jpeg', 'jpg'],
  [ImageMimeType.GIF]: ['gif'],
  [ImageMimeType.WEBP]: ['webp'],
};

// Video
// https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_VideoBlock.html
export const VideoMimeType = {
  MKV: 'video/x-matroska',
  MOV: 'video/quicktime',
  MP4: 'video/mp4',
  WEBM: 'video/webm',
  FLV: 'video/x-flv',
  MPEG: 'video/mpeg',
  WMV: 'video/x-ms-wmv',
  THREE_GP: 'video/3gpp',
} as const;
export type VideoMimeType = (typeof VideoMimeType)[keyof typeof VideoMimeType];

export const videoMimeTypeToExtensions: Record<VideoMimeType, string[]> = {
  [VideoMimeType.MKV]: ['mkv'],
  [VideoMimeType.MOV]: ['mov'],
  [VideoMimeType.MP4]: ['mp4'],
  [VideoMimeType.WEBM]: ['webm'],
  [VideoMimeType.FLV]: ['flv'],
  [VideoMimeType.MPEG]: ['mpeg', 'mpg'],
  [VideoMimeType.WMV]: [], // We don't support WMV as 'file-type' doesn't support it
  [VideoMimeType.THREE_GP]: ['3gp'],
};

// Supported MIME types for documents, images, and videos
export const SupportedMimeType = {
  ...DocumentMimeType,
  ...ImageMimeType,
  ...VideoMimeType,
} as const;
export type SupportedMimeType =
  (typeof SupportedMimeType)[keyof typeof SupportedMimeType];

export const mimeTypeToExtensions: Record<SupportedMimeType, string[]> = {
  ...documentMimeTypeToExtensions,
  ...imageMimeTypeToExtensions,
  ...videoMimeTypeToExtensions,
};

export const extensionToMimeType: Record<string, SupportedMimeType> =
  Object.fromEntries(
    Object.entries(mimeTypeToExtensions).flatMap(([mimeType, extensions]) =>
      extensions.map((ext) => [ext, mimeType as SupportedMimeType])
    )
  );

/**
 * Documents the chat sends to the model as their text rather than as document blocks (#1820).
 * Bedrock takes at most 5 documents in a request, and a chat sends the documents of earlier
 * turns again with every message; text does not count. PDFs (read as pages, pictures
 * included) and the old binary .doc and .xls stay documents.
 */
export const TEXT_EXTRACTED_DOCUMENT_MIME_TYPES: readonly string[] = [
  DocumentMimeType.TXT,
  DocumentMimeType.CSV,
  DocumentMimeType.MD,
  DocumentMimeType.HTML,
  DocumentMimeType.DOCX,
  DocumentMimeType.XLSX,
];

/** Whether a document goes to the model as its text, from its media type or else its name */
export const isTextExtractedDocument = (
  mediaType: string | undefined,
  fileName: string
): boolean => {
  const type =
    mediaType ||
    extensionToMimeType[fileName.split('.').pop()?.toLowerCase() ?? ''];
  return TEXT_EXTRACTED_DOCUMENT_MIME_TYPES.includes(type);
};
