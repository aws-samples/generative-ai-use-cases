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
} from '@generative-ai-use-cases/common';
import { fileTypeFromBuffer, fileTypeFromStream } from 'file-type';
import { FileLimit } from 'generative-ai-use-cases';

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

// Bedrock takes at most 5 documents in a request. Some models leave PDFs out
// of that count (FeatureFlags pdfUncounted, set in model.ts from measurement);
// others reject a sixth PDF with "more than 5 documents" (#1921). Models not
// in the list count PDFs, and a request Bedrock still rejects shows its error.
export const countsPdfsAsDocuments = (modelId: string) =>
  !modelMetadata[modelId]?.flags.pdfUncounted;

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

// Bedrock reads PDFs over 4.5 MB only for Claude 4 and later and Amazon Nova.
// Other models reject them with "The maximum document size is 4.5 MB".
const LARGE_PDF_CLAUDE = /\banthropic\.claude-(?!3-)/;
const NOVA = /\bamazon\.nova-/;

// Nova rejects a file over 25 MB as base64, which is 18.75 MB before encoding (#1922)
const NOVA_MAX_PDF_FILE_SIZE_MB = 18.7;

const largePdfLimitMB = (base: FileLimit, modelId: string) => {
  if (LARGE_PDF_CLAUDE.test(modelId)) return base.maxPdfFileSizeMB;
  if (NOVA.test(modelId) && base.maxPdfFileSizeMB)
    return Math.min(base.maxPdfFileSizeMB, NOVA_MAX_PDF_FILE_SIZE_MB);
  return undefined;
};

// The file limits for one model: its image count limit (FeatureFlags
// maxImageCount), and the larger PDF limit only when the model accepts it.
export const fileLimitForModel = (
  base: FileLimit,
  modelId: string,
  maxImageCount: number | undefined
): FileLimit => {
  const maxImageFileCount = Math.min(
    base.maxImageFileCount,
    maxImageCount ?? Infinity
  );
  const maxPdfFileSizeMB = largePdfLimitMB(base, modelId);
  if (
    maxImageFileCount === base.maxImageFileCount &&
    maxPdfFileSizeMB === base.maxPdfFileSizeMB
  )
    return base;
  return { ...base, maxImageFileCount, maxPdfFileSizeMB };
};
