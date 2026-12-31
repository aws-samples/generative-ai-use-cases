import React, { memo, useMemo } from 'react';
import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { splitCodeIntoChunks } from '../utils/splitCodeIntoChunks';

type Props = {
  language: string;
  code: string;
};

// The chunks share one <pre><code>, so each chunk renders only its tokens
const NoTag: React.FC<React.PropsWithChildren> = ({ children }) => (
  <>{children}</>
);

const CodeChunk = memo(({ language, code }: Props) => (
  <SyntaxHighlighter
    style={vscDarkPlus}
    language={language}
    PreTag={NoTag}
    CodeTag={NoTag}>
    {code}
  </SyntaxHighlighter>
));

/**
 * A code block that is still being written. Highlighting the whole block again
 * for every update gets slow as the code grows, so the code is highlighted in
 * chunks and only the last one is highlighted again. A token that spans two
 * chunks (e.g. a long comment) can have the wrong color until the output ends
 * and the block is highlighted as a whole.
 */
const StreamingCode: React.FC<Props> = ({ language, code }) => {
  const chunks = useMemo(() => splitCodeIntoChunks(code), [code]);

  // The outer elements come from SyntaxHighlighter too, for the same styles
  return (
    <SyntaxHighlighter
      style={vscDarkPlus}
      language={language}
      renderer={() =>
        chunks.map((chunk, index) => (
          <CodeChunk key={index} language={language} code={chunk} />
        ))
      }>
      {''}
    </SyntaxHighlighter>
  );
};

export default StreamingCode;
