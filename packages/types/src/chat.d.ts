import { PrimaryKey } from './base';

export type Chat = PrimaryKey & {
  chatId: string;
  usecase: string;
  title: string;
  updatedDate: string;
  /** Pinned to the top of the history; absent when not pinned. */
  pinned?: boolean;
};

export type ChatSearchCursor = {
  afterChat?: string;
  messagePosition?: { chatDate: string; afterMessage: string };
};

export type ChatSearchResponse = {
  matches: {
    chatId: string;
    title: string;
    excerpt: {
      source: 'title' | 'message';
      before: string;
      match: string;
      after: string;
    };
  }[];
  cursor?: ChatSearchCursor;
};
