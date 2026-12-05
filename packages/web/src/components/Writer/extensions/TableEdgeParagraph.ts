import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const pluginKey = new PluginKey('writerTableEdgeParagraph');

/**
 * Keep an empty paragraph before and after a table that starts or ends the
 * document.
 *
 * A table at either end leaves no position outside it, so the cursor cannot
 * leave it by Enter, arrow keys or clicking beside it. Other block types
 * (lists, headings, code blocks) already have their own way out.
 */
export const TableEdgeParagraph = Extension.create({
  name: 'tableEdgeParagraph',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: pluginKey,
        appendTransaction: (_transactions, _oldState, newState) => {
          const { doc, tr, schema } = newState;
          const paragraph = schema.nodes.paragraph;
          if (!paragraph) return null;

          let changed = false;
          if (doc.lastChild?.type.name === 'table') {
            tr.insert(doc.content.size, paragraph.create());
            changed = true;
          }
          if (doc.firstChild?.type.name === 'table') {
            tr.insert(0, paragraph.create());
            changed = true;
          }
          return changed ? tr : null;
        },
      }),
    ];
  },
});
