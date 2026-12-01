import { produce } from 'immer';

import { ChatState } from './chatSlice';

// storage.local holds 10 MB for the whole extension, and the chat of every
// tab is written as one value. Once that value no longer fits, nothing is
// saved any more, so only the latest screenshots up to this size are saved.
// The rest stay in memory until the service worker stops.
export const SAVED_IMAGE_BUDGET = 5 * 1024 * 1024;

export const limitSavedImages = (state: ChatState): ChatState => {
  // Tab IDs only grow, so a larger ID is a newer tab
  const tabIds = Object.keys(state)
    .map(Number)
    .sort((a, b) => b - a);

  let used = 0;
  return produce(state, (draft) => {
    for (const tabId of tabIds) {
      const messages = draft[tabId].messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const extraData = messages[i].extraData;
        if (!extraData) continue;

        const kept = extraData.filter((data) => {
          if (data.type !== 'image') return true;
          used += data.source.data.length;
          return used <= SAVED_IMAGE_BUDGET;
        });
        if (kept.length === extraData.length) continue;

        if (kept.length > 0) {
          messages[i].extraData = kept;
        } else {
          delete messages[i].extraData;
        }
      }
    }
  });
};
