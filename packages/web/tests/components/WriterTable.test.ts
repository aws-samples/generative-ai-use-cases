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

  it('can add an empty line before a table at the start and remove it', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    expect(editor.state.doc.firstChild?.type.name).toBe('table');
    editor.commands.insertContentAt(0, { type: 'paragraph' });
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    expect(editor.state.doc.childCount).toBeGreaterThanOrEqual(3);
    editor.commands.deleteRange({ from: 0, to: 2 });
    expect(editor.state.doc.firstChild?.type.name).toBe('table');
    editor.destroy();
  });

  it('adds a line above the table on Enter at the start of the first cell', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    // doc(0) > table(1) > row(2) > cell(3) > paragraph(4): text starts at 4
    editor.commands.setTextSelection(4);
    const handled = editor.view.someProp('handleKeyDown', (f) =>
      f(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    expect(handled).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    expect(editor.state.doc.child(1).type.name).toBe('table');
    expect(editor.state.selection.from).toBe(1);
    editor.destroy();
  });

  it('keeps Enter inside a cell that is not at the very start', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    editor.commands.setTextSelection(5);
    editor.view.someProp('handleKeyDown', (f) =>
      f(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    expect(editor.state.doc.firstChild?.type.name).toBe('table');
    editor.destroy();
  });

  it('inserts and deletes a table with the menu commands', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('text');
    editor.commands.setTextSelection(5);
    expect(
      editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
    ).toBe(true);
    expect(editor.isActive('table')).toBe(true);
    expect(editor.commands.addRowAfter()).toBe(true);
    expect(editor.commands.deleteTable()).toBe(true);
    let tables = 0;
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'table') tables++;
    });
    expect(tables).toBe(0);
    editor.destroy();
  });

  it('restores the header row after it was turned off', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    editor.commands.setTextSelection(4);
    const firstCellType = () =>
      editor.state.doc.firstChild?.firstChild?.firstChild?.type.name;
    expect(firstCellType()).toBe('tableHeader');
    editor.commands.toggleHeaderRow();
    expect(firstCellType()).toBe('tableCell');
    editor.commands.toggleHeaderRow();
    expect(firstCellType()).toBe('tableHeader');
    editor.destroy();
  });

  it('deletes every row covered by a multi-cell selection', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h |\n| --- |\n| a |\n| b |\n| c |');
    const table = editor.state.doc.firstChild!;
    expect(table.childCount).toBe(4);
    // Select from the cell in row 2 ("a") to the cell in row 3 ("b")
    const cellPos = (row: number) => {
      let pos = 1; // inside the table
      for (let i = 0; i < row; i++) pos += table.child(i).nodeSize;
      return pos + 1; // the cell inside the row
    };
    editor.commands.setCellSelection({
      anchorCell: cellPos(1),
      headCell: cellPos(2),
    });
    editor.commands.deleteRow();
    const rows = editor.state.doc.firstChild!;
    expect(rows.childCount).toBe(2);
    expect(rows.child(1).textContent).toBe('c');
    editor.destroy();
  });

  it('writes a table with adjusted column widths as a Markdown table', () => {
    const editor = new Editor({ extensions: defaultExtensions, content: '' });
    editor.commands.setContent('| h1 | h2 |\n| --- | --- |\n| a | b |');
    // Set a width on the first column, as dragging its border does
    const tr = editor.state.tr;
    editor.state.doc.descendants((node, pos) => {
      if (
        ['tableCell', 'tableHeader'].includes(node.type.name) &&
        editor.state.doc.resolve(pos).index() === 0
      ) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, colwidth: [150] });
      }
    });
    editor.view.dispatch(tr);
    const markdown = editor.storage.markdown.getMarkdown() as string;
    // Markdown has no column widths: they are dropped, not written as HTML
    expect(markdown).toBe('| h1 | h2 |\n| --- | --- |\n| a | b |\n');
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
