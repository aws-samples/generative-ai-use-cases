import { EditorBubble, removeAIHighlight, useEditor } from 'novel';
import { isNodeSelection, posToDOMRect, type Editor } from '@tiptap/core';

// Where the bubble menu points. With only a cursor in a table, point at the
// table (or at the cursor's row when the table top is scrolled away) so the
// menu does not cover the row being edited. Otherwise point at the selection.
const getMenuAnchorRect = (editor: Editor): DOMRect => {
  const { state, view } = editor;
  const { from, to, empty } = state.selection;
  if (empty && editor.isActive('table')) {
    const { node } = view.domAtPos(from);
    const element = node instanceof Element ? node : node.parentElement;
    const table = element?.closest('table');
    if (table) {
      const tableRect = table.getBoundingClientRect();
      if (tableRect.top >= 0) return tableRect;
      const row = element?.closest('tr');
      if (row) return row.getBoundingClientRect();
    }
  }
  return posToDOMRect(view, from, to);
};
import { Fragment, type ReactNode, useEffect } from 'react';
import { Button } from '../ui/Button';
import { AISelector } from './AISelector';
import { PiMagicWand } from 'react-icons/pi';
import { useTranslation } from 'react-i18next';

interface GenerativeMenuSwitchProps {
  children: ReactNode;
  // Shown instead of the usual menu when the cursor is in a table without
  // a text selection
  tableMenu?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}
const GenerativeMenuSwitch = ({
  children,
  tableMenu,
  open,
  onOpenChange,
}: GenerativeMenuSwitchProps) => {
  const { t } = useTranslation();
  const { editor } = useEditor();
  useEffect(() => {
    if (!open && editor) removeAIHighlight(editor);
  }, [open, editor]);

  if (!editor) return null;

  const tableOnly =
    !!tableMenu && editor.state.selection.empty && editor.isActive('table');

  return (
    <EditorBubble
      // One bubble for both cases: a second bubble plugin positions itself
      // separately and could appear away from the text
      shouldShow={({ editor, state }) => {
        const { selection } = state;
        if (!editor.isEditable || editor.isActive('image')) return false;
        if (isNodeSelection(selection)) return false;
        if (!selection.empty) return true;
        return !!tableMenu && editor.isActive('table');
      }}
      tippyOptions={{
        placement: open ? 'bottom-start' : 'top',
        getReferenceClientRect: () => getMenuAnchorRect(editor),
        onHidden: () => {
          onOpenChange(false);
          editor.chain().unsetHighlight().run();
        },
      }}
      className="border-muted bg-background flex w-fit max-w-[90vw] overflow-hidden rounded-md border shadow-xl">
      {tableOnly && tableMenu}
      {!tableOnly && open && (
        <AISelector open={open} onOpenChange={onOpenChange} />
      )}
      {!tableOnly && !open && (
        <Fragment>
          <Button
            className="gap-1 rounded-none text-purple-500"
            variant="ghost"
            onClick={() => onOpenChange(true)}
            size="sm">
            <PiMagicWand className="h-5 w-5" />
            {t('writer.ai.ask_ai')}
          </Button>
          {children}
        </Fragment>
      )}
    </EditorBubble>
  );
};

export default GenerativeMenuSwitch;
