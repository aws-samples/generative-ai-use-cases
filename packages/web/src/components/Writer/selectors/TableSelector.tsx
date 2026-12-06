import { EditorBubbleItem, useEditor, type EditorInstance } from 'novel';
import {
  PiCaretDown,
  PiTable,
  PiArrowLineUp,
  PiArrowLineDown,
  PiArrowLineLeft,
  PiArrowLineRight,
  PiRows,
  PiColumns,
  PiSquaresFour,
  PiSquareSplitHorizontal,
  PiTrash,
} from 'react-icons/pi';
import { IconType } from 'react-icons/lib';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover';

type TableItem = {
  name: string;
  icon: IconType;
  // Whether the command can run for the current selection
  can: (editor: EditorInstance) => boolean;
  command: (editor: EditorInstance) => void;
};

type TableGroup = TableItem[];

// Row and column commands act on every row/column the selection covers, so
// selecting several cells (drag across them) and deleting removes them all.
const groups: TableGroup[] = [
  [
    {
      name: 'Add row above',
      icon: PiArrowLineUp,
      can: (editor) => editor.can().addRowBefore(),
      command: (editor) => editor.chain().focus().addRowBefore().run(),
    },
    {
      name: 'Add row below',
      icon: PiArrowLineDown,
      can: (editor) => editor.can().addRowAfter(),
      command: (editor) => editor.chain().focus().addRowAfter().run(),
    },
    {
      name: 'Add column left',
      icon: PiArrowLineLeft,
      can: (editor) => editor.can().addColumnBefore(),
      command: (editor) => editor.chain().focus().addColumnBefore().run(),
    },
    {
      name: 'Add column right',
      icon: PiArrowLineRight,
      can: (editor) => editor.can().addColumnAfter(),
      command: (editor) => editor.chain().focus().addColumnAfter().run(),
    },
  ],
  [
    {
      name: 'Toggle header row',
      icon: PiRows,
      can: (editor) => editor.can().toggleHeaderRow(),
      command: (editor) => editor.chain().focus().toggleHeaderRow().run(),
    },
    {
      name: 'Toggle header column',
      icon: PiColumns,
      can: (editor) => editor.can().toggleHeaderColumn(),
      command: (editor) => editor.chain().focus().toggleHeaderColumn().run(),
    },
    {
      name: 'Merge cells',
      icon: PiSquaresFour,
      can: (editor) => editor.can().mergeCells(),
      command: (editor) => editor.chain().focus().mergeCells().run(),
    },
    {
      name: 'Split cell',
      icon: PiSquareSplitHorizontal,
      can: (editor) => editor.can().splitCell(),
      command: (editor) => editor.chain().focus().splitCell().run(),
    },
  ],
  [
    {
      name: 'Delete row',
      icon: PiTrash,
      can: (editor) => editor.can().deleteRow(),
      command: (editor) => editor.chain().focus().deleteRow().run(),
    },
    {
      name: 'Delete column',
      icon: PiTrash,
      can: (editor) => editor.can().deleteColumn(),
      command: (editor) => editor.chain().focus().deleteColumn().run(),
    },
    {
      name: 'Delete table',
      icon: PiTrash,
      can: (editor) => editor.can().deleteTable(),
      command: (editor) => editor.chain().focus().deleteTable().run(),
    },
  ],
];

interface TableSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Row, column and table operations, shown only while the selection is in a table
export const TableSelector = ({ open, onOpenChange }: TableSelectorProps) => {
  const { t } = useTranslation();
  const { editor } = useEditor();
  if (!editor || !editor.isActive('table')) return null;

  return (
    <Popover modal={true} open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        asChild
        className="hover:bg-accent gap-2 rounded-none border-none focus:ring-0">
        <Button size="sm" variant="ghost" className="gap-2">
          <PiTable className="h-4 w-4" />
          <span className="whitespace-nowrap text-sm">{t('writer.table')}</span>
          <PiCaretDown className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent sideOffset={5} align="start" className="w-52 p-1">
        {groups.map((group, index) => (
          <div
            key={index}
            className={index > 0 ? 'mt-1 border-t pt-1' : undefined}>
            {group.map((item) => {
              const enabled = item.can(editor);
              return (
                <EditorBubbleItem
                  key={item.name}
                  onSelect={(editor) => {
                    if (!enabled) return;
                    item.command(editor);
                    onOpenChange(false);
                  }}
                  aria-disabled={!enabled}
                  className={`flex items-center rounded-sm px-2 py-1 text-sm ${
                    enabled
                      ? 'hover:bg-accent cursor-pointer'
                      : 'cursor-not-allowed opacity-40'
                  }`}>
                  <div className="flex items-center space-x-2">
                    <div className="rounded-sm border p-1">
                      <item.icon className="h-3 w-3" />
                    </div>
                    <span>{item.name}</span>
                  </div>
                </EditorBubbleItem>
              );
            })}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
};
