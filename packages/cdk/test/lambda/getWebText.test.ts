import { handler } from '../../lambda/getWebText';
import { InvokeParams, invokeHandler } from './api/testApp';

// Mock the DNS lookup function
jest.mock('dns', () => ({
  ...jest.requireActual('dns'),
  lookup: (
    hostname: string,
    callback: (error: Error | null, address?: unknown) => void
  ) => {
    if (hostname === 'example-internal.com') {
      callback(null, { address: '192.168.1.1', family: 4 });
      return;
    }
    if (hostname === 'non-existent-domain.com') {
      callback(new Error('DNS resolution failed'));
      return;
    }
    callback(null, { address: '8.8.8.8', family: 4 });
  },
}));

// The request the web client sends: GET /web-text?url=...
const event = (url?: string): InvokeParams => ({
  method: 'GET',
  user: 'alice',
  query: url ? { url } : {},
});

// Mock global fetch
global.fetch = jest.fn().mockImplementation(() =>
  Promise.resolve({
    text: () =>
      Promise.resolve(
        '<html><body><h1>Test Title</h1><p>Test content</p></body></html>'
      ),
  })
);

describe('getWebText Lambda handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // Test for successful request with valid URL
  test('returns correct response for valid URL request', async () => {
    // Mock HTML content response
    (global.fetch as jest.Mock).mockImplementation(() =>
      Promise.resolve({
        text: () =>
          Promise.resolve(
            '<html><body><h1>Test Title</h1><p>Test content</p></body></html>'
          ),
      })
    );

    // Execute test
    const result = await invokeHandler(handler, event('https://example.com'));

    // Verify results
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body)).toHaveProperty('text');
    expect(JSON.parse(result.body).text).toContain('Test Title');
    expect(JSON.parse(result.body).text).toContain('Test content');
    expect(global.fetch).toHaveBeenCalledWith('https://example.com');
  });

  // Test for the text of blocks, table cells and words next to each other
  test.each([
    [
      'table cells',
      `<table>
        <tr><th>Year</th><th>Price</th></tr>
        <tr><td>2025</td><td>10</td></tr>
      </table>`,
      ['Year', 'Price', '2025', '10'],
    ],
    [
      'list items',
      `<ul>
        <li>Item 1</li>
        <li>20 users</li>
      </ul>`,
      ['Item 1', '20 users'],
    ],
    [
      'headings and paragraphs',
      '<h1>Plans</h1><p>From April</p><p>Per user</p>',
      ['Plans', 'From April', 'Per user'],
    ],
    [
      'inline elements',
      '<p>A <b>bold</b> <i>word</i> and H<sub>2</sub>O</p>',
      ['A bold word and H2O'],
    ],
    [
      'inline elements after a line break',
      `<p>See the
        <a href="#">guide</a>
        now</p>`,
      ['See the guide now'],
    ],
  ])('keeps the text of %s apart', async (_, body, lines) => {
    (global.fetch as jest.Mock).mockImplementation(() =>
      Promise.resolve({
        text: () => Promise.resolve(`<html><body>${body}</body></html>`),
      })
    );

    const result = await invokeHandler(handler, event('https://example.com'));

    expect(result.statusCode).toBe(200);
    const text: string = JSON.parse(result.body).text;
    expect(text.split('\n').map((line) => line.trim())).toEqual(lines);
  });

  // Test for missing URL parameter
  test('returns 400 error when URL parameter is missing', async () => {
    // Execute test
    const result = await invokeHandler(handler, event());

    // Verify results
    expect(result.statusCode).toBe(400);
    expect(JSON.parse(result.body)).toEqual({
      message: 'url is missing',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Test for invalid URL scheme
  test('returns 403 error when URL scheme is not http or https', async () => {
    // Execute test
    const result = await invokeHandler(handler, event('ftp://example.com'));

    // Verify results
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({
      message: 'Unauthorized URL scheme. Only HTTP or HTTPS is allowed.',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Test for private IP address access
  test('returns 403 error when trying to access private IP address', async () => {
    // Execute test
    const result = await invokeHandler(handler, event('http://192.168.1.1'));

    // Verify results
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({
      message: 'Access to internal networks is not allowed.',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Test for localhost access
  test('returns 403 error when trying to access localhost', async () => {
    // Execute test
    const result = await invokeHandler(handler, event('http://localhost'));

    // Verify results
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({
      message: 'Access to internal networks is not allowed.',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Test for domain resolving to private IP
  test('returns 403 error when domain resolves to private IP', async () => {
    // Execute test - the util.promisify mock handles giving us a private IP
    const result = await invokeHandler(
      handler,
      event('http://example-internal.com')
    );

    // Verify results
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({
      message:
        'Access to domains resolving to internal networks is not allowed.',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Test for DNS lookup error
  test('returns 403 error when DNS lookup fails', async () => {
    // Mock console.error to prevent actual logging during test
    const originalConsoleError = console.error;
    console.error = jest.fn();

    // Execute test - the util.promisify mock will throw an error
    const result = await invokeHandler(
      handler,
      event('http://non-existent-domain.com')
    );

    // Restore console.error
    console.error = originalConsoleError;

    // Verify results
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({
      message: 'Failed to resolve the specified domain.',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Test for fetch error
  test('returns 500 error when fetch fails', async () => {
    // Mock fetch to throw an error
    (global.fetch as jest.Mock).mockImplementation(() =>
      Promise.reject(new Error('Network error'))
    );

    // Mock console.log to prevent actual logging during test
    const originalConsoleLog = console.log;
    console.log = jest.fn();

    // Execute test
    const result = await invokeHandler(handler, event('https://example.com'));

    // Restore console.log
    console.log = originalConsoleLog;

    // Verify results
    expect(result.statusCode).toBe(500);
    expect(JSON.parse(result.body)).toEqual({
      message: 'Internal Server Error',
    });
  });

  // Test for malformed URL
  test('returns 403 error when URL is malformed', async () => {
    // Mock console.error to prevent actual logging during test
    const originalConsoleError = console.error;
    console.error = jest.fn();

    // Execute test
    const result = await invokeHandler(handler, event('not-a-valid-url'));

    // Restore console.error
    console.error = originalConsoleError;

    // Verify results
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({
      message: 'Invalid URL format.',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
