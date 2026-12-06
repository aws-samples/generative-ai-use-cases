import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';

const pluginKey = new PluginKey('writerTableDragDrop');

/**
 * Move the whole table when it is dragged by the drag handle.
 *
 * The drag handle selects the cell under the pointer rather than the table,
 * so dropping it elsewhere would create a new one-cell table at the drop
 * point. When cells (not text) are dropped outside their table, move the
 * table as one block instead, as other blocks move.
 */
export const TableDragDrop = Extension.create({
  name: 'tableDragDrop',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: pluginKey,
        props: {
          handleDrop: (view, event, _slice, moved) => {
            const { state } = view;
            const { selection } = state;
            const draggingCells =
              selection instanceof CellSelection ||
              (selection instanceof NodeSelection &&
                ['tableCell', 'tableHeader', 'tableRow'].includes(
                  selection.node.type.name
                ));
            if (!draggingCells) return false;

            // Find the table that holds the dragged cells
            const $from = selection.$from;
            let depth = $from.depth;
            while (depth > 0 && $from.node(depth).type.name !== 'table') {
              depth--;
            }
            if (depth === 0) return false;
            const table = $from.node(depth);
            const tableFrom = $from.before(depth);
            const tableTo = tableFrom + table.nodeSize;

            const coords = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            if (!coords) return false;

            // Drop between top-level blocks: before or after the block under
            // the pointer, depending on which half of it the pointer is in
            const $drop = state.doc.resolve(coords.pos);
            let insertPos = coords.pos;
            if ($drop.depth > 0) {
              const blockFrom = $drop.before(1);
              const blockDom = view.nodeDOM(blockFrom);
              const rect =
                blockDom instanceof Element
                  ? blockDom.getBoundingClientRect()
                  : null;
              const upperHalf =
                !rect || event.clientY < rect.top + rect.height / 2;
              insertPos = upperHalf ? blockFrom : $drop.after(1);
            }

            // Dropped on the table itself: nothing to move
            if (insertPos >= tableFrom && insertPos <= tableTo) return true;

            const tr = state.tr;
            if (moved) tr.delete(tableFrom, tableTo);
            tr.insert(tr.mapping.map(insertPos), table);
            view.dispatch(tr.scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});
