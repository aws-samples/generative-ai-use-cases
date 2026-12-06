/**
 * Reads the trace of an agent answer as steps (tool calls) and notes (what
 * the model wrote on the way), so they can be shown in plain words.
 *
 * The trace is saved as text: each tool call is a code block named after the
 * tool, holding its input as JSON, and the text between them is notes.
 */

export type TraceItem =
  | { kind: 'note'; text: string }
  | {
      kind: 'step';
      tool: string;
      input: string;
      // False while the call's input is still streaming in
      closed: boolean;
    };

// An opening fence named after a tool, at the end of a line: the text the
// model wrote before the call can run straight into it
const OPEN_FENCE = /^(.*?)```([\w.:-]+)\s*$/;
const CLOSE_FENCE = /^```\s*$/;
// A tool call that starts while a block is open: on a line of its own, or
// straight after the fence that closes the block (the trace has no line
// break between a note and the next call)
const OPEN_IN_BLOCK = /^(```)?```([\w.:-]+)\s*$/;

// Code blocks the model writes in its notes, named after their language in
// lower case. Matched as written: a tool can have the same name in another
// case, such as the Bash tool of the research agent
const CODE_LANGUAGES = new Set([
  'bash',
  'c',
  'cpp',
  'csharp',
  'css',
  'csv',
  'diff',
  'go',
  'html',
  'ini',
  'java',
  'javascript',
  'js',
  'json',
  'json5',
  'jsonc',
  'jsx',
  'markdown',
  'md',
  'mermaid',
  'plaintext',
  'py',
  'python',
  'ruby',
  'rust',
  'sh',
  'shell',
  'sql',
  'text',
  'toml',
  'ts',
  'tsx',
  'txt',
  'typescript',
  'xml',
  'yaml',
  'yml',
  'zsh',
]);

const isCodeLanguage = (name: string): boolean => CODE_LANGUAGES.has(name);

// A tool's input is JSON; a code block with anything else is an example the
// model wrote in its notes, not a tool call
const looksLikeInput = (input: string): boolean => {
  const start = input.trimStart();
  return start === '' || start.startsWith('{') || start.startsWith('[');
};

export const parseTrace = (trace: string): TraceItem[] => {
  const items: TraceItem[] = [];
  let note: string[] = [];
  let step: { tool: string; input: string[] } | null = null;

  const flushNote = () => {
    const text = note.join('\n').trim();
    if (text) items.push({ kind: 'note', text });
    note = [];
  };

  // A block that turned out not to be a tool call goes back into the notes
  const endStep = (closed: boolean) => {
    if (!step) return;
    const input = step.input.join('\n').trim();
    if (!isCodeLanguage(step.tool) && looksLikeInput(input)) {
      flushNote();
      items.push({ kind: 'step', tool: step.tool, input, closed });
    } else {
      note.push('```' + step.tool, ...step.input);
      if (closed) note.push('```');
    }
    step = null;
  };

  for (const line of trace.split('\n')) {
    if (step) {
      if (CLOSE_FENCE.test(line)) {
        endStep(true);
        continue;
      }
      // Another call starts: the block before it ends here, closed or not
      const next = OPEN_IN_BLOCK.exec(line);
      if (next) {
        endStep(!!next[1]);
        step = { tool: next[2], input: [] };
        continue;
      }
      // The input is left as it is, even when it holds backticks
      step.input.push(line);
      continue;
    }
    const open = OPEN_FENCE.exec(line);
    if (open) {
      if (open[1]) note.push(open[1]);
      step = { tool: open[2], input: [] };
    } else {
      note.push(line);
    }
  }
  endStep(false);
  flushNote();
  return items;
};

export const hasSteps = (items: TraceItem[]): boolean =>
  items.some((item) => item.kind === 'step');

export type StepDescription = {
  // Key under trace_step in the translations
  key: string;
  // The query, URL or name the step worked on, when there is one
  detail?: string;
  // The tool's own name, shown for tools without a description
  tool?: string;
};

const parseInput = (input: string): Record<string, unknown> | undefined => {
  try {
    const value = JSON.parse(input);
    return value && typeof value === 'object' ? value : undefined;
  } catch {
    // Still streaming in, or not JSON
    return undefined;
  }
};

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

// A string, or the first string of a list (such as several URLs)
const strOrFirst = (value: unknown): string | undefined =>
  Array.isArray(value) ? str(value.find((v) => str(v))) : str(value);

const firstString = (input?: Record<string, unknown>): string | undefined => {
  if (!input) return undefined;
  for (const value of Object.values(input)) {
    const s = str(value);
    if (s) return s;
  }
  return undefined;
};

/** The tool's own name, without the MCP server in front (mcp__server__name) */
export const toolName = (tool: string): string =>
  tool.startsWith('mcp__')
    ? tool.split('__').slice(2).join('__') || tool
    : tool;

export const describeStep = (tool: string, input: string): StepDescription => {
  const name = toolName(tool);
  const args = parseInput(input);
  const lower = name.toLowerCase();

  if (lower === 'toolsearch') return { key: 'prepare_tools' };
  if (lower === 'todowrite') return { key: 'update_plan' };
  if (lower === 'task')
    return { key: 'subagent', detail: str(args?.description) };
  if (
    lower.includes('web_search') ||
    lower.includes('tavily_search') ||
    lower.includes('tavily-search')
  )
    return { key: 'web_search', detail: str(args?.query) ?? str(args?.q) };
  if (
    lower === 'webfetch' ||
    lower === 'fetch' ||
    lower.includes('tavily_extract') ||
    lower.includes('tavily-extract')
  )
    return {
      key: 'read_page',
      detail: strOrFirst(args?.url) ?? strOrFirst(args?.urls),
    };
  if (
    lower === 'bash' ||
    lower.includes('code_interpreter') ||
    lower.includes('execute_code') ||
    lower.includes('execute_command')
  )
    return { key: 'run_code' };
  if (lower.includes('search_documentation'))
    return { key: 'search_aws_docs', detail: str(args?.search_phrase) };
  if (lower.includes('read_documentation')) {
    // One page ({"url"}) or several ({"requests": [{"url"}, ...]})
    const requests = Array.isArray(args?.requests) ? args.requests : [];
    const first = requests[0] as Record<string, unknown> | undefined;
    return { key: 'read_aws_docs', detail: str(args?.url) ?? str(first?.url) };
  }
  if (lower.includes('current_time')) return { key: 'current_time' };
  return { key: 'other', tool: name, detail: firstString(args) };
};

// The t function of react-i18next
type TFunction = (key: string, options?: Record<string, unknown>) => string;

/** One step in plain words, such as "Search the web: <query>" */
export const stepLabel = (
  t: TFunction,
  item: Extract<TraceItem, { kind: 'step' }>
): { key: string; label: string; detail?: string } => {
  const { key, detail, tool } = describeStep(item.tool, item.input);
  return {
    key,
    label:
      key === 'other'
        ? t('trace_step.other', { tool })
        : t(`trace_step.${key}`),
    detail,
  };
};

/** The latest step or note, for the one line shown while the trace is closed */
export const latestTraceLine = (
  t: TFunction,
  items: TraceItem[]
): string | undefined => {
  const last = items[items.length - 1];
  if (!last) return undefined;
  if (last.kind === 'note') {
    return last.text.split('\n').filter(Boolean).pop();
  }
  const { label, detail } = stepLabel(t, last);
  return detail ? `${label}: ${detail}` : label;
};

/**
 * A step's detail as a link, when it is a web address: the host is shown
 * and the whole address is opened, so a long address does not fill the line
 */
export const detailLink = (
  detail?: string
): { href: string; host: string } | undefined => {
  if (!detail) return undefined;
  try {
    const url = new URL(detail);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return { href: url.toString(), host: url.host };
  } catch {
    return undefined;
  }
};

// Steps the model takes for itself (getting its tools ready), which tell the
// user little: shown quietly and not counted
const QUIET_STEPS = ['prepare_tools'];

export const isQuietStep = (
  item: Extract<TraceItem, { kind: 'step' }>
): boolean => QUIET_STEPS.includes(describeStep(item.tool, item.input).key);

/** The number of steps to show in the summary, without the quiet ones */
export const countSteps = (items: TraceItem[]): number =>
  items.filter((item) => item.kind === 'step' && !isQuietStep(item)).length;
