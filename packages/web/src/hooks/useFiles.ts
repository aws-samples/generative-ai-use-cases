import { create } from 'zustand';
import useFileApi, { FileScope } from './useFileApi';
import { FileLimit, UploadedFileType } from 'generative-ai-use-cases';
import { produce } from 'immer';
import { useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import i18next from 'i18next';
import {
  getFileTypeFromMimeType,
  getMimeTypeFromFileHeader,
  validateMimeTypeAndExtension,
} from '../utils/MediaUtils';

export const extractBaseURL = (url: string) => {
  return url.split(/[?#]/)[0];
};

const useFilesState = create<{
  uploadFiles: (
    id: string,
    files: File[],
    fileLimit: FileLimit,
    accept: string[]
  ) => Promise<void>;
  checkFiles: (
    id: string,
    fileLimit: FileLimit,
    accept: string[]
  ) => Promise<void>;
  uploadedFilesDict: Record<string, UploadedFileType[]>;
  errorMessagesDict: Record<string, string[]>;
  deleteUploadedFile: (
    id: string,
    fileId: string,
    fileLimit: FileLimit,
    accept: string[]
  ) => Promise<boolean>;
  clear: (id: string) => void;
  restore: (id: string, files: UploadedFileType[]) => void;
  base64Cache: Record<string, string>;
  getFileDownloadSignedUrl: (
    s3Url: string,
    cacheBase64?: boolean,
    scope?: FileScope
  ) => Promise<string>;
}>((set, get) => {
  const api = useFileApi();

  const clear = (id: string) => {
    set((state) => ({
      uploadedFilesDict: produce(state.uploadedFilesDict, (draft) => {
        draft[id] = [];
      }),
      errorMessagesDict: produce(state.errorMessagesDict, (draft) => {
        draft[id] = [];
      }),
    }));
  };

  // Put files back in the input, e.g. after a send that failed. The files
  // stay in S3 when the input is cleared, so the same entries can be reused.
  const restore = (id: string, files: UploadedFileType[]) => {
    set((state) => ({
      uploadedFilesDict: produce(state.uploadedFilesDict, (draft) => {
        draft[id] = files;
      }),
    }));
  };

  // Convert JS File Object to UploadedFileType to handle file upload status
  const convertFile2UploadedFileType = async (file: File) => {
    const mimeType = await getMimeTypeFromFileHeader(file);
    const fileType = getFileTypeFromMimeType(mimeType);
    const fileId = uuidv4();
    return {
      id: fileId,
      file,
      name: file.name,
      type: fileType,
      mimeType,
      uploading: true,
      errorMessages: [],
    } as UploadedFileType;
  };

  const getImageDimensions = (
    file: File
  ): Promise<{ width: number; height: number }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        const img = new Image();

        img.onload = () => {
          resolve({
            width: img.width,
            height: img.height,
          });
        };

        img.onerror = () => {
          reject(new Error('Failed to load image'));
        };

        if (e.target?.result) {
          img.src = e.target.result as string;
        }
      };

      reader.onerror = () => {
        reject(new Error('Failed to read file'));
      };

      reader.readAsDataURL(file);
    });
  };

  // The Bedrock Converse API rejects images whose longest side exceeds
  // 8 000 px (single image) or 3 000 px (many-image request).  Claude
  // models also down-scale anything above 2 576 px internally, so there
  // is no quality loss in resizing client-side.  Resizing also shrinks
  // the payload, making the 3.75 MB file-size limit easier to satisfy.
  const MAX_IMAGE_DIMENSION = 2576;

  /**
   * Resize an image File so its longest side is at most MAX_IMAGE_DIMENSION.
   * Returns the original File unchanged when no resize is needed, when the
   * format should not be re-encoded (animated GIF, SVG), or when the browser
   * cannot decode or re-encode it. In that case validation and Bedrock
   * report the problem as before.
   */
  const resizeImageIfNeeded = async (file: File): Promise<File> => {
    if (!file.type.startsWith('image/')) return file;
    if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;

    try {
      const { width, height } = await getImageDimensions(file);
      const longestSide = Math.max(width, height);
      if (longestSide <= MAX_IMAGE_DIMENSION) return file;

      const scale = MAX_IMAGE_DIMENSION / longestSide;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      const img = await createImageBitmap(file);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.close();

      // Keep PNG to preserve transparency; re-encode everything else as JPEG
      const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const quality = outputType === 'image/jpeg' ? 0.9 : undefined;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, outputType, quality)
      );
      // toBlob passes null when the canvas cannot be encoded (e.g. memory)
      if (!blob) return file;

      let name = file.name;
      if (outputType === 'image/jpeg' && !/\.jpe?g$/i.test(name)) {
        name = name.replace(/\.[^.]+$/, '.jpg');
      }
      return new File([blob], name, { type: outputType });
    } catch (e) {
      // e.g. HEIC in Chrome, or a corrupt file
      console.warn('Image resize skipped:', e);
      return file;
    }
  };

  // Validated given uploadedFiles, return updated uploadedFiles (no side effect) and errorMessages
  const validateUploadedFiles = async (
    uploadedFiles: UploadedFileType[],
    fileLimit: FileLimit,
    accept: string[]
  ) => {
    // Bedrock accepts at most 5 documents in a whole request, past turns
    // included, so documents already in the conversation are counted first.
    // Images have no such limit across turns, so they are counted per message.
    const previousFileCount = fileLimit.previousFileCount ?? 0;
    let fileCount = previousFileCount;
    let imageFileCount = 0;
    let videoFileCount = 0;

    // Validate uploaded files
    const updatedFiles: UploadedFileType[] = await Promise.all(
      uploadedFiles.map(async (uploadedFile) => {
        const errorMessages: string[] = [];
        const extension = uploadedFile.file.name.split('.').pop() as string;

        // Validate file extension and MIME type (case-insensitive)
        const isFileExtensionAccepted = accept.includes(
          `.${extension.toLowerCase()}`
        );
        const isMimeTypeValid =
          uploadedFile.mimeType &&
          validateMimeTypeAndExtension(
            uploadedFile.mimeType,
            extension.toLowerCase()
          );
        if (accept && accept.length === 0) {
          errorMessages.push(i18next.t('files.error.modelNotSupported'));
        } else if (!isFileExtensionAccepted) {
          errorMessages.push(
            i18next.t('files.error.invalidExtension', {
              fileName: uploadedFile.file.name,
              acceptedExtensions: accept.join(', '),
            })
          );
        } else if (!isMimeTypeValid) {
          errorMessages.push(
            i18next.t('files.error.mimeMismatch', {
              fileName: uploadedFile.file.name,
            })
          );
        }

        // Filter by file size
        const getMaxFileSizeMB = (fileType: string) => {
          if (fileType.includes('image')) return fileLimit.maxImageFileSizeMB;
          if (fileType.includes('video')) return fileLimit.maxVideoFileSizeMB;
          if (extension.toLowerCase() === 'pdf' && fileLimit.maxPdfFileSizeMB)
            return fileLimit.maxPdfFileSizeMB;
          return fileLimit.maxFileSizeMB;
        };
        const maxSizeMB = getMaxFileSizeMB(uploadedFile.file.type) || 0;
        const isFileSizeAllowed = uploadedFile.file.size <= maxSizeMB * 1e6;
        if (!isFileSizeAllowed) {
          errorMessages.push(
            i18next.t('files.error.fileSizeExceeded', {
              fileName: uploadedFile.file.name,
              maxSize: maxSizeMB,
            })
          );
        }

        // Filter by file count
        let isFileNumberAllowed = false;
        if (uploadedFile.type === 'image') {
          imageFileCount += 1;
          isFileNumberAllowed =
            imageFileCount <= (fileLimit.maxImageFileCount || 0);
          if (!isFileNumberAllowed) {
            errorMessages.push(
              i18next.t('files.error.imageCountExceeded', {
                maxCount: fileLimit.maxImageFileCount,
              })
            );
          }
          if (fileLimit.strictImageDimensions) {
            const dimension = await getImageDimensions(uploadedFile.file);
            const isAcceptableDimension = fileLimit.strictImageDimensions.some(
              (d) => {
                return (
                  d.width === dimension.width && d.height === dimension.height
                );
              }
            );

            if (!isAcceptableDimension) {
              const humanReadableDimensions = fileLimit.strictImageDimensions
                .map((d) => `${d.width}x${d.height}`)
                .join(', ');
              errorMessages.push(
                i18next.t('files.error.invalidImageDimension', {
                  allowedDimensions: humanReadableDimensions,
                  uploadedDimension: `${dimension.width}x${dimension.height}`,
                })
              );
            }
          }
        } else if (uploadedFile.type === 'video') {
          videoFileCount += 1;
          isFileNumberAllowed =
            videoFileCount <= (fileLimit.maxVideoFileCount || 0);
          if (!isFileNumberAllowed) {
            errorMessages.push(
              i18next.t('files.error.videoCountExceeded', {
                maxCount: fileLimit.maxVideoFileCount,
              })
            );
          }
        } else if (
          fileLimit.uncountedPdfs &&
          extension.toLowerCase() === 'pdf'
        ) {
          // Not one of the 5 documents for this model (#1921)
          isFileNumberAllowed = true;
        } else {
          fileCount += 1;
          isFileNumberAllowed = fileCount <= (fileLimit.maxFileCount || 0);
          if (!isFileNumberAllowed) {
            // When PDFs are left out of the count, say so: otherwise a user
            // who attached many PDFs reads the limit as covering them too.
            const exceptPdf = fileLimit.uncountedPdfs ? 'ExceptPdf' : '';
            errorMessages.push(
              previousFileCount > 0
                ? i18next.t(`files.error.fileCountExceededInChat${exceptPdf}`, {
                    maxCount: fileLimit.maxFileCount,
                    previousCount: previousFileCount,
                  })
                : i18next.t(`files.error.fileCountExceeded${exceptPdf}`, {
                    maxCount: fileLimit.maxFileCount,
                  })
            );
          }
        }

        return {
          ...uploadedFile,
          errorMessages: errorMessages,
        } as UploadedFileType;
      })
    );

    return {
      uploadedFiles: updatedFiles,
      errorMessages: [
        ...new Set(
          updatedFiles.flatMap((uploadedFile) => uploadedFile.errorMessages)
        ),
      ],
    };
  };

  // Refresh error messages
  const checkFiles = async (
    id: string,
    fileLimit: FileLimit,
    accept: string[]
  ) => {
    // Get current files
    const currentUploadedFiles = get().uploadedFilesDict[id] ?? [];

    // Get updated error messages
    const { uploadedFiles: newUploadedFiles, errorMessages } =
      await validateUploadedFiles(currentUploadedFiles, fileLimit, accept);

    set(
      produce((state) => {
        state.uploadedFilesDict[id] = newUploadedFiles;
        state.errorMessagesDict[id] = errorMessages;
      })
    );
  };

  // Handle File Uploads
  const uploadFiles = async (
    id: string,
    files: File[],
    fileLimit: FileLimit,
    accept: string[]
  ) => {
    // Get File
    const currentUploadedFiles = get().uploadedFilesDict[id] ?? [];
    // Resize large images before validation so they fit within the Bedrock
    // dimension limits and the file-size budget.
    const resizedFiles = await Promise.all(
      files.map((f) => resizeImageIfNeeded(f))
    );
    const uploadedFiles = await Promise.all(
      resizedFiles.map((f) => convertFile2UploadedFileType(f))
    );
    const newUploadedFiles: UploadedFileType[] = [
      ...currentUploadedFiles,
      ...uploadedFiles,
    ];

    // Validate File
    const { uploadedFiles: validatedFiles, errorMessages } =
      await validateUploadedFiles(newUploadedFiles, fileLimit, accept);

    // Update zustand to reflect current status to UI

    set(
      produce((state) => {
        state.uploadedFilesDict[id] = validatedFiles;
        state.errorMessagesDict[id] = errorMessages;
      })
    );
    // Upload File
    get().uploadedFilesDict[id].forEach((uploadedFile, idx) => {
      if (!uploadedFile.uploading) return;

      // "Upload image => Get signed URL => Download image" takes time to display the image on the screen, so select the image and display it immediately (UX improvement)
      const reader = new FileReader();
      reader.readAsDataURL(uploadedFile.file);
      reader.onload = () => {
        set(
          produce((state) => {
            state.uploadedFilesDict[id][idx].base64EncodedData =
              reader.result?.toString();
          })
        );
      };

      const mediaFormat = uploadedFile.file.name.split('.').pop() as string;

      // Get signed URL (execute in parallel without await to improve UX)
      api
        .getSignedUrl({
          filename: uploadedFile.file.name,
          mediaFormat: mediaFormat,
        })
        .then(async (signedUrlRes) => {
          const signedUrl = signedUrlRes.data;
          const fileUrl = extractBaseURL(signedUrl); // Remove query parameters from signed URL
          // Upload file
          api.uploadFile(signedUrl, { file: uploadedFile.file }).then(() => {
            const currentIdx = get().uploadedFilesDict[id].findIndex(
              (file) => file.id === uploadedFile.id
            ); // If the previous file is deleted during upload, the idx changes
            set(
              produce((state) => {
                state.uploadedFilesDict[id][currentIdx].uploading = false;
                state.uploadedFilesDict[id][currentIdx].s3Url = fileUrl;
                state.base64Cache = {
                  ...state.base64Cache,
                  [fileUrl]: reader.result?.toString() ?? '',
                };
              })
            );
          });
        });
    });
  };

  // Delete Uploaded File
  const deleteUploadedFile = async (
    id: string,
    fileId: string,
    fileLimit: FileLimit,
    accept: string[]
  ) => {
    const findTargetIndex = () =>
      get().uploadedFilesDict[id].findIndex((file) => file.id === fileId);

    let targetIndex = findTargetIndex();
    if (targetIndex > -1) {
      // "https://BUCKET_NAME.s3.REGION.amazonaws.com/<key>" format is set
      const s3Url = get().uploadedFilesDict[id][targetIndex].s3Url ?? '';

      if (api.isUserFileUrl(s3Url)) {
        // Set deleting state
        set(
          produce((state) => {
            state.uploadedFilesDict[id][targetIndex].deleting = true;
          })
        );

        await api.deleteUploadedFile(s3Url);

        // If other images are deleted during deletion processing, the index shifts, so get it again
        targetIndex = findTargetIndex();
        set(
          produce((state) => {
            state.uploadedFilesDict[id].splice(targetIndex, 1);
          })
        );

        // Refresh error messages
        await checkFiles(id, fileLimit, accept);

        return true;
      }
    }
    return false;
  };

  // Move getFileDownloadSignedUrl to useFileApi and add Base64 cache functionality
  const getFileDownloadSignedUrl = async (
    s3Url: string,
    cacheBase64?: boolean,
    scope?: FileScope
  ) => {
    const url = await api.getFileDownloadSignedUrl(s3Url, scope);

    // If Base64 cache is requested
    if (cacheBase64) {
      try {
        const response = await fetch(url);
        const blob = await response.blob();
        const reader = new FileReader();

        const base64Data = await new Promise<string>((resolve) => {
          reader.onloadend = () => resolve(reader.result as string);
          reader.readAsDataURL(blob);
        });

        // Update cache
        set((state) => ({
          base64Cache: {
            ...state.base64Cache,
            [s3Url]: base64Data,
          },
        }));
      } catch (error) {
        console.error('Failed to cache base64 data:', error);
      }
    }

    return url;
  };

  return {
    clear,
    restore,
    uploadedFilesDict: {},
    errorMessagesDict: {},
    uploadFiles,
    checkFiles,
    deleteUploadedFile,
    base64Cache: {},
    getFileDownloadSignedUrl,
  };
});

const useFiles = (id: string) => {
  const {
    uploadFiles,
    checkFiles,
    clear,
    restore,
    uploadedFilesDict,
    deleteUploadedFile,
    errorMessagesDict,
    base64Cache,
    getFileDownloadSignedUrl,
  } = useFilesState();

  return {
    uploadFiles: (files: File[], fileLimit: FileLimit, accept: string[]) =>
      uploadFiles(id, files, fileLimit, accept),
    checkFiles: useCallback(
      (fileLimit: FileLimit, accept: string[]) =>
        checkFiles(id, fileLimit, accept),
      [checkFiles, id]
    ),
    errorMessages: errorMessagesDict[id] ?? [],
    clear: () => clear(id),
    restore: (files: UploadedFileType[]) => restore(id, files),
    uploadedFiles: uploadedFilesDict[id] ?? [],
    deleteUploadedFile: (
      fileId: string,
      fileLimit: FileLimit,
      accept: string[]
    ) => deleteUploadedFile(id, fileId, fileLimit, accept),
    uploading:
      uploadedFilesDict[id]?.some((uploadedFile) => uploadedFile.uploading) ??
      false,
    base64Cache,
    getFileDownloadSignedUrl,
  };
};

export default useFiles;
