import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  filterMentionCandidates,
  MentionCandidate,
  mentionQuery,
  removeMentionQuery,
} from '../utils/mention';

export type MentionOptions = {
  candidates: MentionCandidate[];
  selected?: { label: string; model?: string } | null;
  onSelect: (candidate: MentionCandidate | null) => void;
};

/**
 * "@" mentions in a text input: the candidates for the "@..." being typed at
 * the end of `content`, and choosing one with the keyboard or the mouse.
 * Without `options`, mentions are not offered.
 */
const useMention = (
  content: string,
  onChangeContent: (content: string) => void,
  options?: MentionOptions
) => {
  const query = options ? mentionQuery(content) : null;
  const candidates = useMemo(
    () =>
      options && query !== null
        ? filterMentionCandidates(options.candidates, query)
        : [],
    [options, query]
  );
  // Esc closes the list until the text changes
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    setDismissed(false);
  }, [content]);
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => {
    setActiveIndex(0);
  }, [query]);
  const isOpen = candidates.length > 0 && !dismissed;

  const choose = useCallback(
    (candidate: MentionCandidate) => {
      onChangeContent(removeMentionQuery(content));
      options?.onSelect(candidate);
    },
    [content, onChangeContent, options]
  );

  /** Moves in the list and chooses; true when it handled the key. */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (!isOpen) return false;
      const count = candidates.length;
      if (e.key === 'ArrowDown') {
        setActiveIndex((i) => (i + 1) % count);
      } else if (e.key === 'ArrowUp') {
        setActiveIndex((i) => (i - 1 + count) % count);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        choose(candidates[activeIndex] ?? candidates[0]);
      } else if (e.key === 'Escape') {
        setDismissed(true);
      } else {
        return false;
      }
      e.preventDefault();
      return true;
    },
    [isOpen, candidates, activeIndex, choose]
  );

  /**
   * Starts a mention at the end of the text, which lists the candidates. When
   * one is already being typed, only lists its candidates again.
   */
  const start = useCallback(() => {
    setDismissed(false);
    if (query !== null) return;
    onChangeContent(
      content === '' || /\s$/.test(content) ? `${content}@` : `${content} @`
    );
  }, [content, onChangeContent, query]);

  return {
    isOpen,
    candidates,
    activeIndex,
    setActiveIndex,
    choose,
    onKeyDown,
    start,
  };
};

export default useMention;
