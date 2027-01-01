import { PrimaryKey } from './base';

export type Chat = PrimaryKey & {
  chatId: string;
  usecase: string;
  title: string;
  updatedDate: string;
  /** Pinned to the top of the history; absent when not pinned. */
  pinned?: boolean;
};

/** A folder of the user's own, to keep chats of one topic together. */
export type ChatFolder = {
  folderId: string;
  name: string;
  /** When the folder was made (epoch milliseconds). */
  createdAt: string;
};

/** A folder and the chats in it. */
export type ChatFolderWithChats = ChatFolder & {
  chats: Chat[];
};
