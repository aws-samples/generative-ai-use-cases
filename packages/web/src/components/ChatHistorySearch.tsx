import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatSearchCursor, ChatSearchResponse } from 'generative-ai-use-cases';
import { Link } from 'react-router-dom';
import useHttp from '../hooks/useHttp';
import { decomposeId } from '../utils/ChatUtils';

const ChatHistorySearch = ({ query }: { query: string }) => {
  const { t } = useTranslation();
  const { api } = useHttp();
  const [pageRequest, setPageRequest] = useState<{ cursor?: ChatSearchCursor }>(
    {}
  );
  const [matches, setMatches] = useState<ChatSearchResponse['matches']>([]);
  const [cursor, setCursor] = useState<ChatSearchCursor>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .post<ChatSearchResponse>(
        'chats/search',
        { query, cursor: pageRequest.cursor },
        { signal: controller.signal }
      )
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setMatches((previous) =>
          pageRequest.cursor ? [...previous, ...data.matches] : data.matches
        );
        setCursor(data.cursor);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, query, pageRequest]);

  const requestPage = (next?: ChatSearchCursor) => {
    setFailed(false);
    setLoading(true);
    setPageRequest({ cursor: next });
  };

  return (
    <section aria-label={t('chat.search_history_content')} aria-busy={loading}>
      <ul className="space-y-1">
        {matches.map(({ chatId, title, excerpt }) => {
          const highlighted = (
            <>
              {excerpt.before}
              <mark className="bg-amber-200 text-black">{excerpt.match}</mark>
              {excerpt.after}
            </>
          );
          return (
            <li key={chatId}>
              <Link
                className="hover:bg-aws-sky block rounded p-2"
                to={`/chat/${decomposeId(chatId)}`}>
                <div className="truncate text-sm">
                  {excerpt.source === 'title'
                    ? highlighted
                    : title || t('chat.history')}
                </div>
                {excerpt.source === 'message' && (
                  <p className="break-words text-xs">{highlighted}</p>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {loading && <p role="status">{t('common.loading')}</p>}
      {failed && <p role="alert">{t('chat.search_history_error')}</p>}
      {!loading && !failed && !cursor && matches.length === 0 && (
        <p role="status">{t('chat.search_history_empty')}</p>
      )}
      {!loading && (failed || cursor) && (
        <button
          type="button"
          className="my-2 hover:underline"
          onClick={() => requestPage(failed ? pageRequest.cursor : cursor)}>
          {failed
            ? t('chat.search_history_retry')
            : t('chat.search_history_more')}
        </button>
      )}
    </section>
  );
};

export default ChatHistorySearch;
