// encodeURIComponent leaves !'()* as is, and a parenthesis ends a Markdown link
export const encodeUrlString = (str: string): string => {
  try {
    return encodeURIComponent(str).replace(
      /[!'()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
    );
  } catch (e) {
    console.error('Failed to URL-encode string:', e);
    return str;
  }
};

const decodeUrlString = (str: string): string => {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
};

const encodeS3Key = (key: string): string =>
  key.split('/').map(encodeUrlString).join('/');

export const resolveDocumentUrl = (uri: string, region: string): string => {
  if (uri.startsWith('s3://')) {
    const s3Uri = /^s3:\/\/([^/]+)\/(.+)$/s.exec(uri);
    if (!s3Uri) return '';
    return `https://s3.${region}.amazonaws.com/${s3Uri[1]}/${encodeS3Key(s3Uri[2])}`;
  }

  // AWS does not document whether these keys arrive encoded, so accept both
  const s3Url =
    /^(https:\/\/(?:[^/]+\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com\/)(.+)$/s.exec(
      uri
    );
  if (s3Url) return s3Url[1] + encodeS3Key(decodeUrlString(s3Url[2]));

  return URL.canParse(uri) ? new URL(uri).href : uri;
};

export const documentFileName = (url: string): string =>
  decodeUrlString(url.split('/').pop() ?? '');
