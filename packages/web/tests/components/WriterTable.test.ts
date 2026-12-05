// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { defaultExtensions } from '../../src/components/Writer/extensions';

const toMarkdown = (input: string): string => {
  const editor = new Editor({ extensions: defaultExtensions, content: '' });
  editor.commands.setContent(input);
  const markdown = editor.storage.markdown.getMarkdown() as string;
  editor.destroy();
  return markdown;
};

describe('Writer tables', () => {
  it('keeps a Markdown table passed as the initial sentence', () => {
    const markdown = toMarkdown('| h1 | h2 |\n| --- | --- |\n| a | b |');
    expect(markdown).toContain('| h1 | h2 |');
    expect(markdown).toContain('| a | b |');
  });

  it('keeps a paragraph after a table that ends the document', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    expect(editor.state.doc.lastChild?.type.name).toBe('paragraph');
    editor.destroy();
  });

  it('keeps a paragraph before a table that starts the document', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    editor.destroy();
  });

  it('keeps an HTML table passed as the initial sentence', () => {
    const markdown = toMarkdown(
      '<table><tbody><tr><th>h</th></tr><tr><td>c</td></tr></tbody></table>'
    );
    expect(markdown).toContain('| h |');
    expect(markdown).toContain('| c |');
  });
});
