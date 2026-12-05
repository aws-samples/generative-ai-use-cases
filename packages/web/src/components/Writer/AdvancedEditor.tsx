import './writer.css';
import 'katex/dist/katex.min.css';
import { getDefaultEditorContent, emptyContent } from './lib/content';
import {
  EditorCommand,
  EditorCommandEmpty,
  EditorCommandItem,
  EditorCommandList,
  EditorContent,
  type EditorInstance,
  EditorRoot,
  ImageResizer,
  type JSONContent,
  handleCommandNavigation,
} from 'novel';
import {
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { defaultExtensions } from './extensions';
import { ColorSelector } from './selectors/ColorSelector';
import { LinkSelector } from './selectors/LinkSelector';
import { NodeSelector } from './selectors/NodeSelector';
import { TableSelector } from './selectors/TableSelector';
import { Separator } from './ui/Separator';

import GenerativeMenuSwitch from './generative/GenerativeMenuSwitch';
import { TextButtons } from './selectors/TextButton';
import { slashCommand, suggestionItems } from './SlashCommand';

import hljs from 'highlight.js/lib/core';
import Card from '../Card';
import Button from '../Button';
import ButtonIcon from '../ButtonIcon';
import { PiTrash, PiChatText, PiSpinner } from 'react-icons/pi';
import useWriter from '../../hooks/useWriter';
import { Editor } from '@tiptap/react';
import Select from '../Select';
import { MODELS } from '../../hooks/useModel';
import { AICommentManager, useComments } from './extensions/AIComments';
import { layoutCommentCards } from './lib/commentLayout';
import ButtonCopy from '../ButtonCopy';
import DiffMatchPatch from 'diff-match-patch';
import { DocumentComment } from 'generative-ai-use-cases';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

const extensions = [...defaultExtensions, slashCommand];

interface Props {
  initialSentence?: string; // Only for initial value from URL parameters
}

interface CommentItemProps {
  comment: DocumentComment;
  onReplace: () => void;
  onRemove: () => void;
  onClick: () => void;
  style?: React.CSSProperties;
}

const CommentItem: React.FC<CommentItemProps> = ({
  comment,
  onReplace,
  onRemove,
  onClick,
}) => {
  const { t } = useTranslation();

  // Add a function for calculating the difference in the component
  const getCharacterDiff = (oldText: string, newText: string) => {
    const dmp = new DiffMatchPatch();
    const diffs = dmp.diff_main(oldText, newText);
    dmp.diff_cleanupSemantic(diffs);

    return diffs.map(([type, text], i) => {
      if (type === -1) {
        return (
          <span
            key={i}
            className="bg-red-100 text-red-600 line-through dark:bg-red-950/30 dark:text-red-400">
            {text}
          </span>
        );
      }
      if (type === 1) {
        return (
          <span
            key={i}
            className="bg-green-100 text-green-600 dark:bg-green-950/30 dark:text-green-400">
            {text}
          </span>
        );
      }
      return <span key={i}>{text}</span>;
    });
  };

  return (
    <Card>
      <div className="mb-5" onClick={onClick}>
        <div className="flex flex-col gap-2 rounded p-2">
          {comment.replace ? (
            <div>{getCharacterDiff(comment.excerpt, comment.replace)}</div>
          ) : (
            <div>{comment.excerpt}</div>
          )}
          {comment.replace && (
            <Button onClick={onReplace} className="ml-auto">
              {t('writer.replace')}
            </Button>
          )}
        </div>
      </div>
      <div className="mb-2 text-sm">{comment.comment}</div>
      <ButtonIcon onClick={onRemove}>
        <PiTrash />
      </ButtonIcon>
    </Card>
  );
};

const TailwindAdvancedEditor: React.FC<Props> = ({ initialSentence }) => {
  const { t } = useTranslation();
  const { write, modelId, setModelId } = useWriter();
  const { modelIds: availableModels, modelDisplayName } = MODELS;
  const [commentManager, setCommentManager] = useState<AICommentManager | null>(
    null
  );
  const [initialContent, setInitialContent] = useState<null | JSONContent>(
    null
  );
  const [saveStatus, setSaveStatus] = useState(true);
  const [text, setText] = useState('');
  const [html, setHtml] = useState('');
  const [charsCount, setCharsCount] = useState(0);

  const [openNode, setOpenNode] = useState(false);
  const [openTable, setOpenTable] = useState(false);
  const [openColor, setOpenColor] = useState(false);
  const [openLink, setOpenLink] = useState(false);
  const [openAI, setOpenAI] = useState(false);

  const { comments, commentState, filteredComments, loading } = useComments();
  const [commentLayout, setCommentLayout] = useState<{
    tops: Record<number, number>;
    height: number;
  }>({ tops: {}, height: 0 });

  const [editorRef, setEditorRef] = useState<Editor | null>(null);
  const commentRefs = useRef<(HTMLDivElement | null)[]>([]);
  const commentListRef = useRef<HTMLDivElement | null>(null);

  // Set the comment manager when the editor is initialized
  const handleEditorCreated = useCallback(
    (editor: Editor) => {
      setEditorRef(editor);
      setCommentManager(new AICommentManager(editor, write, t));
      // Set the sentence passed via URL parameters here instead of via
      // initialContent, because the markdown extension's setContent parses
      // string content as markdown (initialContent only accepts JSONContent)
      if (initialSentence) {
        editor.commands.setContent(initialSentence);
        // A table at the very start leaves no place to type above it. Add an
        // empty line once on import; the user can delete it afterwards.
        if (editor.state.doc.firstChild?.type.name === 'table') {
          editor.commands.insertContentAt(0, { type: 'paragraph' });
        }
      }
    },
    [write, t, initialSentence]
  );

  // Apply Codeblock Highlighting on the HTML from editor.getHTML()
  const highlightCodeblocks = (content: string) => {
    const doc = new DOMParser().parseFromString(content, 'text/html');
    doc.querySelectorAll('pre code').forEach((el) => {
      // @ts-expect-error https://highlightjs.readthedocs.io/en/latest/api.html?highlight=highlightElement#highlightelement
      hljs.highlightElement(el);
    });
    return new XMLSerializer().serializeToString(doc);
  };

  // Place each comment next to the text it points at. This runs after the
  // cards are on the screen, so it uses their real heights, and again
  // whenever the text moves (edit, replace, removed comment, resize).
  const layoutComments = useCallback(() => {
    const list = commentListRef.current;
    if (!list || !editorRef || !commentManager) return;

    const listTop = list.getBoundingClientRect().top;
    const shown = comments
      .map((comment, idx) => ({ comment, idx }))
      .filter(({ comment }) => !commentState[comment.excerpt]);
    const { tops, height } = layoutCommentCards(
      shown.map(({ comment, idx }) => {
        const matches = commentManager.findTextPosition(comment.excerpt);
        return {
          textTop:
            matches.length > 0
              ? editorRef.view.coordsAtPos(matches[0].from).top - listTop
              : null,
          height: commentRefs.current[idx]?.offsetHeight ?? 0,
        };
      })
    );
    const next = {
      tops: Object.fromEntries(shown.map(({ idx }, i) => [idx, tops[i]])),
      height,
    };
    setCommentLayout((prev) =>
      prev.height === next.height &&
      JSON.stringify(prev.tops) === JSON.stringify(next.tops)
        ? prev
        : next
    );
  }, [commentManager, editorRef, comments, commentState]);

  // When comments are added, removed, or the spinner shows or hides
  useLayoutEffect(() => {
    layoutComments();
  }, [layoutComments, loading]);

  // When the text changes
  useEffect(() => {
    if (!editorRef) return;
    editorRef.on('update', layoutComments);
    return () => {
      editorRef.off('update', layoutComments);
    };
  }, [editorRef, layoutComments]);

  // When the window size changes
  const debouncedLayoutComments = useDebouncedCallback(layoutComments, 100);
  useEffect(() => {
    window.addEventListener('resize', debouncedLayoutComments);
    return () => {
      window.removeEventListener('resize', debouncedLayoutComments);
    };
  }, [debouncedLayoutComments]);

  // Save the content when the editor is updated
  const debouncedUpdates = useDebouncedCallback(
    async (editor: EditorInstance) => {
      setCharsCount(editor.storage.characterCount.characters());
      window.localStorage.setItem(
        'html-content',
        highlightCodeblocks(editor.getHTML())
      );
      window.localStorage.setItem(
        'novel-content',
        JSON.stringify(editor.getJSON())
      );
      window.localStorage.setItem(
        'markdown',
        editor.storage.markdown.getMarkdown()
      );
      setSaveStatus(true);
      setText(editor.storage.markdown.getMarkdown() || ' ');
      setHtml(editor.getHTML() || ' ');
    },
    500
  );

  // Set the initial content
  // (when initialSentence is given, the content is set as markdown in
  // handleEditorCreated; start from an empty document here)
  useEffect(() => {
    const storedContent = window.localStorage.getItem('novel-content');
    const content = initialSentence
      ? emptyContent
      : storedContent
        ? JSON.parse(storedContent)
        : getDefaultEditorContent(t);
    setInitialContent(content);
  }, [initialSentence, t]);

  // Click handler for the review button
  const handleExecClick = async () => {
    if (!commentManager) return;
    await commentManager.execAnnotation();
  };

  // Click handler for the clear button
  const handleClear = () => {
    if (editorRef) {
      editorRef.commands.setContent(emptyContent);
      commentManager?.clearComments();
      debouncedUpdates(editorRef);
      toast.info(t('writer.clear_success'));
    }
  };

  // Click handler for the tutorial button
  const handleTutorialClick = () => {
    if (editorRef) {
      editorRef.commands.setContent(getDefaultEditorContent(t));
      commentManager?.clearComments();
      debouncedUpdates(editorRef);
      toast.info(t('writer.tutorial_success'));
    }
  };

  if (!initialContent) return null;

  return (
    <div className="relative m-auto w-full max-w-screen-lg">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Select
            value={modelId}
            onChange={setModelId}
            options={availableModels.map((m) => ({
              value: m,
              label: modelDisplayName(m),
            }))}
            className="w-48"
          />
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="bg-accent text-muted-foreground rounded-lg px-2 py-1">
              {saveStatus ? t('writer.saved') : t('writer.saving')}
            </div>
            {charsCount > 0 && (
              <div className="bg-accent text-muted-foreground rounded-lg px-2 py-1">
                {charsCount} {t('writer.characters')}
              </div>
            )}
            <ButtonCopy
              text={text}
              html={html}
              className="hover:bg-accent/80 border"
            />
            <Button outlined onClick={handleClear}>
              {t('writer.clear')}
            </Button>
            <Button outlined onClick={handleTutorialClick}>
              {t('writer.tutorial')}
            </Button>
            <Button
              onClick={handleExecClick}
              disabled={loading}
              className="flex items-center gap-2">
              {loading ? (
                <PiSpinner className="h-4 w-4 animate-spin" />
              ) : (
                <PiChatText className="h-4 w-4" />
              )}
              {t('writer.review')}
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-col md:flex-row">
        <div className="relative grow">
          <EditorRoot>
            <EditorContent
              initialContent={initialContent}
              extensions={extensions}
              className="border-muted bg-background relative min-h-[500px] w-full max-w-screen-lg sm:mb-[calc(20vh)] sm:rounded-lg sm:border sm:shadow-lg"
              editorProps={{
                handleDOMEvents: {
                  keydown: (_view, event) => handleCommandNavigation(event),
                },
                attributes: {
                  class:
                    'prose prose-lg dark:prose-invert prose-headings:font-title font-default focus:outline-none max-w-full',
                },
              }}
              onUpdate={({ editor }) => {
                debouncedUpdates(editor);
                setSaveStatus(false);
              }}
              onCreate={({ editor }) => {
                handleEditorCreated(editor);
                debouncedUpdates(editor);
                setSaveStatus(true);
              }}
              slotAfter={<ImageResizer />}>
              <EditorCommand className="border-muted bg-background z-50 h-auto max-h-[330px] overflow-y-auto rounded-md border px-1 py-2 shadow-md transition-all">
                <EditorCommandEmpty className="text-muted-foreground px-2">
                  {t('writer.no_results')}
                </EditorCommandEmpty>
                <EditorCommandList>
                  {suggestionItems.map((item) => (
                    <EditorCommandItem
                      value={item.title}
                      onCommand={(val) => item.command?.(val)}
                      className="hover:bg-accent aria-selected:bg-accent flex w-full items-center space-x-2 rounded-md px-2 py-1 text-left text-sm"
                      key={item.title}>
                      <div className="border-muted bg-background flex h-10 w-10 items-center justify-center rounded-md border">
                        {item.icon}
                      </div>
                      <div>
                        <p className="font-medium">{item.title}</p>
                        <p className="text-muted-foreground text-xs">
                          {item.description}
                        </p>
                      </div>
                    </EditorCommandItem>
                  ))}
                </EditorCommandList>
              </EditorCommand>

              <GenerativeMenuSwitch
                open={openAI}
                onOpenChange={setOpenAI}
                tableMenu={
                  <TableSelector open={openTable} onOpenChange={setOpenTable} />
                }>
                <Separator orientation="vertical" />
                <NodeSelector open={openNode} onOpenChange={setOpenNode} />
                <Separator orientation="vertical" />
                <TableSelector open={openTable} onOpenChange={setOpenTable} />

                <LinkSelector open={openLink} onOpenChange={setOpenLink} />
                <Separator orientation="vertical" />
                <Separator orientation="vertical" />
                <TextButtons />
                <Separator orientation="vertical" />
                <ColorSelector open={openColor} onOpenChange={setOpenColor} />
              </GenerativeMenuSwitch>
            </EditorContent>
          </EditorRoot>
        </div>

        {commentManager && filteredComments.length > 0 && (
          <div className="w-80 min-w-80 lg:ml-2">
            {!loading && commentManager && filteredComments.length === 0 && (
              <div className="mb-2 ml-2">{t('writer.no_issues')}</div>
            )}
            {loading && (
              <div className="mb-2 ml-2 flex justify-center">
                <PiSpinner className="h-4 w-4 animate-spin" />
              </div>
            )}

            <div
              ref={commentListRef}
              className="relative"
              style={{ height: commentLayout.height }}>
              {commentManager &&
                comments.map((comment, idx) => {
                  if (commentState[comment.excerpt]) return null;
                  const top = commentLayout.tops[idx];
                  return (
                    <div
                      key={`${comment.excerpt}-${idx}`}
                      ref={(el) => (commentRefs.current[idx] = el)}
                      className="absolute left-0 right-0 pb-2"
                      // Hidden until placed, for a card that just arrived
                      style={{
                        top: top ?? 0,
                        visibility: top === undefined ? 'hidden' : undefined,
                      }}>
                      <CommentItem
                        comment={comment}
                        onReplace={() => {
                          commentManager.replaceSentence(comment);
                        }}
                        onRemove={() => {
                          commentManager.removeComment(comment);
                        }}
                        onClick={() => commentManager.focusComment(comment)}
                      />
                    </div>
                  );
                })}
            </div>

            {commentManager && filteredComments.length > 0 && !loading && (
              <div className="mt-4 flex justify-end gap-3">
                <Button outlined onClick={() => commentManager.clearComments()}>
                  {t('writer.clear_comments')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default TailwindAdvancedEditor;
