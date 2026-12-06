import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const pluginKey = new PluginKey('writerTableEscape');

/**
 * Keep an empty paragraph after a table that ends the document.
 *
 * A table placed last leaves no position after it, so the cursor cannot
 * leave it by Enter, arrow keys or clicking below it. Other block types
 * (lists, headings, code blocks) already have their own way out.
 */
export const TableEscape = Extension.create({
  name: 'tableEscape',

  addKeyboardShortcuts() {
    return {
      // Enter at the very start of a table's first cell adds a line above
      // the table (otherwise there is no way to type above a leading table).
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0) return false;

        for (let depth = $from.depth; depth > 0; depth--) {
          const node = $from.node(depth);
          if (node.type.name !== 'table') continue;
          const tableStart = $from.before(depth);
          // The cursor must be in the first cell of the first row
          if ($from.start(depth + 3) !== tableStart + 4) return false;
          return editor
            .chain()
            .insertContentAt(tableStart, { type: 'paragraph' })
            .setTextSelection(tableStart + 1)
            .run();
        }
        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: pluginKey,
        appendTransaction: (_transactions, _oldState, newState) => {
          const { doc, tr, schema } = newState;
          const last = doc.lastChild;
          const paragraph = schema.nodes.paragraph;
          if (!last || !paragraph || last.type.name !== 'table') return null;
          return tr.insert(doc.content.size, paragraph.create());
        },
      }),
    ];
  },
});
