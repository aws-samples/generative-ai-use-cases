import { classifyStreamingError } from '../../../lambda/utils/streamingError';

const validation = (message: string) => {
  const e = new Error(message);
  e.name = 'ValidationException';
  return e;
};

describe('classifyStreamingError', () => {
  // Messages as Bedrock returns them (from production logs in #1672, and
  // requests over the context window of Nova, gpt-oss and Mistral in #1895).
  it.each([
    [
      'The document file name can only contain alphanumeric characters, whitespace characters, hyphens, parentheses, and square brackets. The name can\u0027t contain more than one consecutive whitespace character.',
      'INVALID_FILE_NAME',
    ],
    [
      "Messages can't contain duplicate document names. Rename the document and retry your request.",
      'DUPLICATE_FILE_NAME',
    ],
    [
      "You can't include more than 5 documents in a request. Reduce the number of documents and retry your request.",
      'TOO_MANY_DOCUMENTS',
    ],
    [
      'The maximum document size is 4.5 MB. Reduce the size of your document and retry your request.',
      'DOCUMENT_TOO_LARGE',
    ],
    [
      'The model returned the following errors: messages.0.content.0.image.source.bytes: At least one of the image dimensions exceed max allowed size: 8000 pixels',
      'IMAGE_DIMENSIONS_TOO_LARGE',
    ],
    [
      'The model returned the following errors: messages.0.content.20.image.source.base64.data: At least one of the image dimensions exceed max allowed size for many-image requests: 3000 pixels',
      'IMAGE_DIMENSIONS_TOO_LARGE',
    ],
    [
      'Unsupported MIME type: application/x-bat. Retry your request with a supported file type: xlsx, txt, pdf, csv, md, doc, html, xls, docx',
      'UNSUPPORTED_FILE_TYPE',
    ],
    [
      'The model returned the following errors: prompt is too long: 1011576 tokens > 1000000 maximum',
      'CONTEXT_TOO_LONG',
    ],
    ['Input is too long for requested model.', 'CONTEXT_TOO_LONG'],
    [
      'The model returned the following errors: Input Tokens Exceeded: Number of input tokens exceeds maximum length. Please update the input to try again.',
      'CONTEXT_TOO_LONG',
    ],
    [
      'The model returned the following errors: validation_error: ErrorEvent { error: APIError { type: "BadRequestError", code: Some(400), message: "Input length (160073) exceeds model\'s maximum context length (131072).", param: None } }',
      'CONTEXT_TOO_LONG',
    ],
    [
      'The model returned the following errors: validation_error: ErrorEvent { error: APIError { type: "BadRequestError", code: Some(400), message: "This model\'s maximum context length is 262144 tokens. However, you requested 8192 output tokens and your prompt contains 300010 input tokens, for a total of 308202 tokens. Please reduce the length of the input prompt or the number of requested output tokens. (parameter=input_tokens, value=300010)", param: None } }',
      'CONTEXT_TOO_LONG',
    ],
    [
      'The model returned the following errors: messages: text content blocks must be non-empty',
      'EMPTY_MESSAGE',
    ],
  ])('classifies "%s"', (message, expected) => {
    expect(classifyStreamingError(validation(message))).toBe(expected);
  });

  it('falls back to UNKNOWN_ERROR for an unrecognized validation message', () => {
    expect(
      classifyStreamingError(validation('Something new went wrong.'))
    ).toBe('UNKNOWN_ERROR');
  });

  it('only classifies ValidationException', () => {
    const e = new Error('prompt is too long');
    e.name = 'InternalServerException';
    expect(classifyStreamingError(e)).toBe('UNKNOWN_ERROR');
  });

  it('classifies an exception event thrown mid-stream as a plain object', () => {
    // Shape the SDK's event-stream reader throws for an exception frame.
    expect(
      classifyStreamingError({
        message:
          'The model returned the following errors: prompt is too long: 1011576 tokens > 1000000 maximum',
      })
    ).toBe('CONTEXT_TOO_LONG');
  });

  it('classifies a Nova exception event thrown mid-stream', () => {
    // Nova reports an over-long input as an exception event in the stream.
    expect(
      classifyStreamingError({
        message:
          'The model returned the following errors: Input Tokens Exceeded: Number of input tokens exceeds maximum length. Please update the input to try again.',
      })
    ).toBe('CONTEXT_TOO_LONG');
  });

  it('does not classify other named plain objects', () => {
    expect(
      classifyStreamingError({
        name: 'ThrottlingException',
        message: 'prompt is too long',
      })
    ).toBe('UNKNOWN_ERROR');
  });

  it('handles non-Error values', () => {
    expect(classifyStreamingError('boom')).toBe('UNKNOWN_ERROR');
    expect(classifyStreamingError(undefined)).toBe('UNKNOWN_ERROR');
  });
});
