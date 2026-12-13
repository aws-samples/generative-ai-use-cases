import { getMimeTypeFromFileHeader } from './MediaUtils';

/**
 * Fetch a file from a download URL as a `File` named `name`, so a file from
 * My Files is attached the same way as one chosen on the computer: the same
 * checks, and its own copy in the conversation.
 *
 * Uploads are stored with the content type `file/*`, so the type is read
 * from the file header (as for a file from the computer) instead.
 */
export const fetchAsFile = async (url: string, name: string): Promise<File> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${name}: ${response.status}`);
  }
  const blob = await response.blob();
  const type = await getMimeTypeFromFileHeader(new File([blob], name));
  return new File([blob], name, { type: type ?? '' });
};

/**
 * Save a file from a download URL under `name`. The URL is on another
 * origin, where `<a download>` is ignored, so the file is fetched first.
 */
export const saveFromUrl = async (url: string, name: string) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${name}: ${response.status}`);
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = name;
    a.click();
  } finally {
    // Let the download start before the URL is revoked
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
};
