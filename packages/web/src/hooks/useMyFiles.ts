import axios from 'axios';
import { mutate as mutateGlobal } from 'swr';
import {
  GetMyFileUploadSignedUrlRequest,
  GetMyFileUploadSignedUrlResponse,
  ListMyFilesResponse,
  MyFile,
  MyFolderRequest,
} from 'generative-ai-use-cases';
import useHttp from './useHttp';

const MY_FILES_KEY = 'file/mine';

/** Read the list again, e.g. after an agent may have written files. */
export const refreshMyFiles = () => mutateGlobal(MY_FILES_KEY);

/** The user's own files (My Files), kept until they delete them. */
const useMyFiles = () => {
  const http = useHttp();
  // A download URL for one of the user's files, named by its path
  const downloadUrl = async (file: MyFile): Promise<string> =>
    (
      await http.api.get<string>('file/mine/url', {
        params: { path: file.name },
      })
    ).data;
  const { data, isLoading, mutate } =
    http.get<ListMyFilesResponse>(MY_FILES_KEY);

  return {
    files: data ?? [],
    isLoading,
    reload: () => mutate(),
    /**
     * Upload files into a folder ('' for the top); a file with the same path
     * replaces the one there.
     */
    upload: async (files: File[], folder = '') => {
      for (const file of files) {
        const req: GetMyFileUploadSignedUrlRequest = {
          filename: folder ? `${folder}/${file.name}` : file.name,
          size: file.size,
        };
        const { data: url } = await http.post<
          GetMyFileUploadSignedUrlResponse,
          GetMyFileUploadSignedUrlRequest
        >('file/mine/url', req);
        await axios({
          method: 'PUT',
          url,
          headers: { 'Content-Type': 'file/*' },
          data: file,
        });
      }
      await mutate();
    },
    /** The file's content as a File, to attach it to a chat */
    toFile: async (file: MyFile): Promise<File> => {
      const url = await downloadUrl(file);
      const blob = await (await fetch(url)).blob();
      return new File([blob], file.name.split('/').pop() ?? file.name, {
        type: blob.type,
      });
    },
    download: async (file: MyFile) => {
      window.open(await downloadUrl(file), '_blank');
    },
    remove: async (file: MyFile) => {
      await http.api.delete('file/mine', { params: { path: file.name } });
      await mutate();
    },
    createFolder: async (path: string) => {
      const req: MyFolderRequest = { path };
      await http.post('file/mine/folder', req);
      await mutate();
    },
    /** Delete a folder and everything in it. */
    removeFolder: async (path: string) => {
      await http.api.delete('file/mine/folder', { params: { path } });
      await mutate();
    },
  };
};

export default useMyFiles;
