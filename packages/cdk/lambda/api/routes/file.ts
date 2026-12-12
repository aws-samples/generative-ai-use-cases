import { Router } from 'express';
import { handler as getSignedUrlHandler } from '../../getFileUploadSignedUrl';
import { handler as getFileDownloadSignedUrlHandler } from '../../getFileDownloadSignedUrl';
import { handler as deleteFileHandler } from '../../deleteFile';
import { handler as listMyFilesHandler } from '../../listMyFiles';
import { handler as getMyFileUploadSignedUrlHandler } from '../../getMyFileUploadSignedUrl';
import {
  createHandler as createMyFolderHandler,
  deleteHandler as deleteMyFolderHandler,
} from '../../myFileFolders';
import {
  deleteHandler as deleteMyFileHandler,
  downloadHandler as downloadMyFileHandler,
} from '../../myFileItems';
import { route, sendText } from '../../utils/http';

export const router = Router();

router.post('/url', route(getSignedUrlHandler));
// Files and cited documents shown to the caller.
router.get('/url', route(getFileDownloadSignedUrlHandler));
router.delete('/', route(deleteFileHandler));
// The caller's own files (users/<sub>/files/ in the My Files bucket), named
// by their path: the key is always under the verified caller's prefix.
// Off unless the deployment turns My Files on (myFilesEnabled)
router.use('/mine', (_request, response, next) => {
  if (process.env.MY_FILES_ENABLED !== 'true') {
    sendText(response, 404);
    return;
  }
  next();
});
router.get('/mine', route(listMyFilesHandler));
router.post('/mine/url', route(getMyFileUploadSignedUrlHandler));
router.get('/mine/url', route(downloadMyFileHandler));
router.delete('/mine', route(deleteMyFileHandler));
router.post('/mine/folder', route(createMyFolderHandler));
router.delete('/mine/folder', route(deleteMyFolderHandler));
