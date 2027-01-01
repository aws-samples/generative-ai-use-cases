// RFC3986 Encoding
// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/encodeURIComponent#encoding_for_rfc3986
const encodeRFC3986URI = (uri: string) => {
  return encodeURI(uri).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
};

const isEncoded = (uri: string): boolean => {
  try {
    return decodeURI(uri) !== uri;
  } catch {
    // A % that doesn't start an escape sequence (e.g. "100%.pdf") makes decodeURI throw, so the
    // URI isn't encoded yet
    return false;
  }
};

export const cleanEncode = (uri: string): string => {
  // Check if uri is encoded, and encode it if not already encoded
  return isEncoded(uri) ? uri : encodeRFC3986URI(uri);
};
