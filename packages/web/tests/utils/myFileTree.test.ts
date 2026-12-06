import { describe, it, expect } from 'vitest';
import { MyFile } from 'generative-ai-use-cases';
import {
  buildMyFileTree,
  formatMyFileLimit,
  isFolderMarker,
} from '../../src/utils/myFileTree';

const file = (name: string): MyFile => ({
  name,
  size: 1,
  lastModified: '2026-11-29T00:00:00.000Z',
});

describe('buildMyFileTree', () => {
  it('nests files in their folders, folders first and by name', () => {
    const tree = buildMyFileTree([
      file('z.md'),
      file('project/notes.md'),
      file('project/minutes/1.md'),
      file('a.md'),
    ]);
    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'folder:project',
      'file:a.md',
      'file:z.md',
    ]);
    const project = tree[0];
    expect(
      project.kind === 'folder' && project.children.map((n) => n.path)
    ).toEqual(['project/minutes', 'project/notes.md']);
  });

  it('keeps an empty folder from its marker without listing the marker', () => {
    const tree = buildMyFileTree([file('empty/.keep')]);
    expect(tree).toEqual([
      { kind: 'folder', name: 'empty', path: 'empty', children: [] },
    ]);
    expect(isFolderMarker(file('empty/.keep'))).toBe(true);
    expect(isFolderMarker(file('notes.keep.md'))).toBe(false);
  });
});

describe('formatMyFileLimit', () => {
  it('shows the limit in MB, GB or TB', () => {
    expect(formatMyFileLimit(500 * 1024 * 1024)).toBe('500 MB');
    expect(formatMyFileLimit(1024 * 1024 * 1024)).toBe('1 GB');
    expect(formatMyFileLimit(5 * 1024 * 1024 * 1024)).toBe('5 GB');
    expect(formatMyFileLimit(1024 * 1024 * 1024 * 1024)).toBe('1 TB');
  });
});
