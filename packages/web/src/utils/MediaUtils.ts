import {
  ImageMimeType,
  VideoMimeType,
  SupportedMimeType,
  documentMimeTypeToExtensions,
  imageMimeTypeToExtensions,
  videoMimeTypeToExtensions,
  mimeTypeToExtensions,
  extensionToMimeType,
  modelMetadata,
  isTextExtractedDocument,
} from '@generative-ai-use-cases/common';
import { fileTypeFromBuffer, fileTypeFromStream } from 'file-type';
import { ExtraData, FileLimit } from 'generative-ai-use-cases';

// Sets of supported MIME types
const imageMimeTypeSet = new Set(Object.values(ImageMimeType));
const videoMimeTypeSet = new Set(Object.values(VideoMimeType));

// Some MIME types are not normalized, so we need to map them to their normalized types
const mimeTypeAlias: Record<string, SupportedMimeType> = {
  // mpeg
  'video/MP1S': 'video/mpeg',
  'video/MP2P': 'video/mpeg',
};

export const getMimeTypeFromFileHeader = async (file: File) => {
  // Some file types (e.g. mkv) may not be properly detected by the browser,
  // so this function detects the mime type based on the file header
  let mimeType;
  try {
    mimeType = (await fileTypeFromStream(file.stream()))?.mime;
  } catch (error) {
    console.error('Error reading MIME type from stream:', error);
    try {
      const arrayBuffer = await file.slice(0, 4096).arrayBuffer(); // Only read the first 4KB
      mimeType = (await fileTypeFromBuffer(arrayBuffer))?.mime;
    } catch (error) {
      console.error('Error reading MIME type from buffer:', error);
      throw new Error('Error reading MIME type from file');
    }
  }

  // Some file types are not supported by the file-type library.
  // In this case, we fall back to using common MIME types based on the file extension.
  // https://github.com/sindresorhus/file-type/tree/main?tab=readme-ov-file#supported-file-types
  if (!mimeType || mimeType === 'application/x-cfb') {
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    mimeType = extensionToMimeType[extension] || '';
  }

  return (mimeTypeAlias[mimeType] || mimeType) as SupportedMimeType;
};

// Accepted file extensions (preceded by '.')
const addDot = (ext: string) => `.${ext}`;
export const AcceptedDotExtensions = {
  doc: Object.values(documentMimeTypeToExtensions).flat().map(addDot),
  image: Object.values(imageMimeTypeToExtensions).flat().map(addDot),
  video: Object.values(videoMimeTypeToExtensions).flat().map(addDot),
};

// Get file type from MIME type
export const getFileTypeFromMimeType = (mimeType: SupportedMimeType) => {
  if (imageMimeTypeSet.has(mimeType as ImageMimeType)) return 'image';
  if (videoMimeTypeSet.has(mimeType as VideoMimeType)) return 'video';
  return 'file';
};

// Validate if MIME type and extension are compatible
export const validateMimeTypeAndExtension = (
  mimeType: SupportedMimeType,
  extension: string
) => {
  if (mimeType in mimeTypeToExtensions) {
    const extensions = mimeTypeToExtensions[mimeType as SupportedMimeType];
    const ext = extension.startsWith('.') ? extension.slice(1) : extension;
    return extensions.includes(ext.toLowerCase()) || false;
  }
  return false; // MIME type is not supported
};

// The file limits of a screen (base) narrowed to one model, from its
// FeatureFlags in model.ts:
// - maxImageCount: fewer images than the screen allows
// - maxPdfFileSizeMB: PDFs over 4.5 MB, up to the lower of the screen's and
//   the model's limit. Without it PDFs are limited like other documents, as
//   other models reject them with "The maximum document size is 4.5 MB".
// - pdfUncounted: PDFs left out of the 5 documents (#1921)
// A model GenU does not know keeps the documented limits. These are only a
// pre-check: a request Bedrock still rejects shows Bedrock's error.
export const fileLimitForModel = (
  base: FileLimit,
  modelId: string
): FileLimit => {
  const flags = modelMetadata[modelId]?.flags ?? {};
  const maxImageFileCount = Math.min(
    base.maxImageFileCount,
    flags.maxImageCount ?? Infinity
  );
  const maxPdfFileSizeMB =
    base.maxPdfFileSizeMB && flags.maxPdfFileSizeMB
      ? Math.min(base.maxPdfFileSizeMB, flags.maxPdfFileSizeMB)
      : undefined;
  const pdfUncounted = flags.pdfUncounted || undefined;
  if (
    maxImageFileCount === base.maxImageFileCount &&
    maxPdfFileSizeMB === base.maxPdfFileSizeMB &&
    pdfUncounted === base.pdfUncounted
  )
    return base;
  return { ...base, maxImageFileCount, maxPdfFileSizeMB, pdfUncounted };
};

// Documents attached earlier in a chat that count toward the 5 documents of
// the next request (FileLimit previousFileCount). They are sent again with
// every message (#1685). Word, Excel, text and the like are sent as their
// text, which does not count (#1820), and PDFs do not count for models that
// set pdfUncounted (#1921).
export const countPreviousDocuments = (
  extraData: ExtraData[],
  pdfUncounted: boolean
): number =>
  extraData.filter(
    (data) =>
      data.type === 'file' &&
      !isTextExtractedDocument(data.source.mediaType, data.name) &&
      !(pdfUncounted && data.source.mediaType === 'application/pdf')
  ).length;
