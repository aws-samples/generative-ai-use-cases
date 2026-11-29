import { MyFile } from 'generative-ai-use-cases';
import { MY_FOLDER_MARKER } from '@generative-ai-use-cases/common';

export type MyFileTreeNode =
  | { kind: 'folder'; name: string; path: string; children: MyFileTreeNode[] }
  | { kind: 'file'; name: string; path: string; file: MyFile };

/**
 * The user's files as a tree. Folders come from the paths (`a/b/c.md`) and
 * from the markers that keep empty folders. Folders come first, then files,
 * each sorted by name.
 */
export const buildMyFileTree = (files: MyFile[]): MyFileTreeNode[] => {
  const root: MyFileTreeNode[] = [];
  const folders = new Map<string, MyFileTreeNode[]>([['', root]]);

  const folderChildren = (path: string): MyFileTreeNode[] => {
    const existing = folders.get(path);
    if (existing) return existing;
    const slash = path.lastIndexOf('/');
    const parent = folderChildren(slash < 0 ? '' : path.slice(0, slash));
    const children: MyFileTreeNode[] = [];
    parent.push({
      kind: 'folder',
      name: path.slice(slash + 1),
      path,
      children,
    });
    folders.set(path, children);
    return children;
  };

  for (const file of files) {
    const slash = file.name.lastIndexOf('/');
    const folder = slash < 0 ? '' : file.name.slice(0, slash);
    const name = file.name.slice(slash + 1);
    const children = folderChildren(folder);
    if (name !== MY_FOLDER_MARKER) {
      children.push({ kind: 'file', name, path: file.name, file });
    }
  }

  const sort = (nodes: MyFileTreeNode[]) => {
    nodes.sort((a, b) =>
      a.kind !== b.kind
        ? a.kind === 'folder'
          ? -1
          : 1
        : a.name.localeCompare(b.name)
    );
    nodes.forEach((n) => n.kind === 'folder' && sort(n.children));
  };
  sort(root);
  return root;
};

/** True for the empty objects that only keep a folder. */
export const isFolderMarker = (file: MyFile): boolean =>
  file.name === MY_FOLDER_MARKER || file.name.endsWith(`/${MY_FOLDER_MARKER}`);

/** A size limit for messages, in MB, GB or TB. */
export const formatMyFileLimit = (bytes: number): string => {
  let size = bytes / (1024 * 1024);
  for (const unit of ['MB', 'GB']) {
    if (size < 1024) return `${Math.round(size * 10) / 10} ${unit}`;
    size /= 1024;
  }
  return `${Math.round(size * 10) / 10} TB`;
};
