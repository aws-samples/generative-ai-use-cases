import { Router } from 'express';
import { handler as createChatHandler } from '../../createChat';
import { handler as listChatsHandler } from '../../listChats';
import { handler as findChatByIdHandler } from '../../findChatById';
import { handler as deleteChatHandler } from '../../deleteChat';
import { handler as updateTitleHandler } from '../../updateTitle';
import { handler as updateChatPinHandler } from '../../updateChatPin';
import { handler as listPinnedChatsHandler } from '../../listPinnedChats';
import { handler as listChatFoldersHandler } from '../../listChatFolders';
import { handler as createChatFolderHandler } from '../../createChatFolder';
import { handler as updateChatFolderHandler } from '../../updateChatFolder';
import { handler as deleteChatFolderHandler } from '../../deleteChatFolder';
import { handler as updateChatFolderOfChatHandler } from '../../updateChatFolderOfChat';
import { handler as listMessagesHandler } from '../../listMessages';
import { handler as createMessagesHandler } from '../../createMessages';
import { handler as updateFeedbackHandler } from '../../updateFeedback';
import { route } from '../../utils/http';

export const router = Router();

router.post('/', route(createChatHandler));
router.get('/', route(listChatsHandler));
// Before '/:chatId', which would take 'pinned' or 'folders' as a chat id
router.get('/pinned', route(listPinnedChatsHandler));
router.get('/folders', route(listChatFoldersHandler));
router.post('/folders', route(createChatFolderHandler));
router.put('/folders/:folderId', route(updateChatFolderHandler));
router.delete('/folders/:folderId', route(deleteChatFolderHandler));
router.get('/:chatId', route(findChatByIdHandler));
router.delete('/:chatId', route(deleteChatHandler));
router.put('/:chatId/title', route(updateTitleHandler));
router.put('/:chatId/pin', route(updateChatPinHandler));
router.put('/:chatId/folder', route(updateChatFolderOfChatHandler));
router.get('/:chatId/messages', route(listMessagesHandler));
router.post('/:chatId/messages', route(createMessagesHandler));
router.post('/:chatId/feedbacks', route(updateFeedbackHandler));
