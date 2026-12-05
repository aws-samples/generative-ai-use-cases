import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const pluginKey = new PluginKey('writerTrailingNode');

/**
 * Keep an empty paragraph after a table that ends the document.
 *
 * A table placed last leaves no position after it, so the cursor cannot
 * leave it by Enter, arrow keys or clicking below it. Other block types
 * (lists, headings, code blocks) already have their own way out.
 */
export const TrailingNode = Extension.create({
  name: 'trailingNode',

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
