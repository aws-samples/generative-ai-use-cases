import { PrimaryKey } from './base';

export type Chat = PrimaryKey & {
  chatId: string;
  usecase: string;
  title: string;
  updatedDate: string;
  /** Pinned to the top of the history; absent when not pinned. */
  pinned?: boolean;
};
