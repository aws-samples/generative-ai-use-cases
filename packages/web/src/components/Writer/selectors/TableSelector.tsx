import {
  EditorBubble,
  EditorBubbleItem,
  useEditor,
  type EditorInstance,
} from 'novel';
import {
  PiCaretDown,
  PiTable,
  PiArrowLineUp,
  PiArrowLineDown,
  PiArrowLineLeft,
  PiArrowLineRight,
  PiTrash,
} from 'react-icons/pi';
import { IconType } from 'react-icons/lib';
import { Button } from '../ui/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover';

type TableItem = {
  name: string;
  icon: IconType;
  command: (editor: EditorInstance) => void;
};

const items: TableItem[] = [
  {
    name: 'Add row above',
    icon: PiArrowLineUp,
    command: (editor) => editor.chain().focus().addRowBefore().run(),
  },
  {
    name: 'Add row below',
    icon: PiArrowLineDown,
    command: (editor) => editor.chain().focus().addRowAfter().run(),
  },
  {
    name: 'Add column left',
    icon: PiArrowLineLeft,
    command: (editor) => editor.chain().focus().addColumnBefore().run(),
  },
  {
    name: 'Add column right',
    icon: PiArrowLineRight,
    command: (editor) => editor.chain().focus().addColumnAfter().run(),
  },
  {
    name: 'Delete row',
    icon: PiTrash,
    command: (editor) => editor.chain().focus().deleteRow().run(),
  },
  {
    name: 'Delete column',
    icon: PiTrash,
    command: (editor) => editor.chain().focus().deleteColumn().run(),
  },
  {
    name: 'Delete table',
    icon: PiTrash,
    command: (editor) => editor.chain().focus().deleteTable().run(),
  },
];

interface TableSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Row, column and table operations, shown only while the selection is in a table
export const TableSelector = ({ open, onOpenChange }: TableSelectorProps) => {
  const { editor } = useEditor();
  if (!editor || !editor.isActive('table')) return null;

  return (
    <Popover modal={true} open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        asChild
        className="hover:bg-accent gap-2 rounded-none border-none focus:ring-0">
        <Button size="sm" variant="ghost" className="gap-2">
          <PiTable className="h-4 w-4" />
          <span className="whitespace-nowrap text-sm">Table</span>
          <PiCaretDown className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent sideOffset={5} align="start" className="w-48 p-1">
        {items.map((item) => (
          <EditorBubbleItem
            key={item.name}
            onSelect={(editor) => {
              item.command(editor);
              onOpenChange(false);
            }}
            className="hover:bg-accent flex cursor-pointer items-center rounded-sm px-2 py-1 text-sm">
            <div className="flex items-center space-x-2">
              <div className="rounded-sm border p-1">
                <item.icon className="h-3 w-3" />
              </div>
              <span>{item.name}</span>
            </div>
          </EditorBubbleItem>
        ))}
      </PopoverContent>
    </Popover>
  );
};

// A small menu that appears when the cursor is in a table without a text
// selection (the main bubble menu only opens on a selection)
export const TableBubble = ({ open, onOpenChange }: TableSelectorProps) => {
  const { editor } = useEditor();
  if (!editor) return null;

  return (
    <EditorBubble
      pluginKey="writerTableBubble"
      shouldShow={({ editor, state }) =>
        editor.isEditable && state.selection.empty && editor.isActive('table')
      }
      tippyOptions={{ placement: 'top-start' }}
      className="border-muted bg-background flex w-fit overflow-hidden rounded-md border shadow-xl">
      <TableSelector open={open} onOpenChange={onOpenChange} />
    </EditorBubble>
  );
};
