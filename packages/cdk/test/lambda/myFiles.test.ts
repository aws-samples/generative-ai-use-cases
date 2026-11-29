import {
  myFolderKey,
  sanitizeFilePath,
  myFileKey,
  myFilesPrefix,
} from '@generative-ai-use-cases/common';

describe('my files', () => {
  test('a name is one file under the user’s own prefix', () => {
    expect(myFilesPrefix('u-1')).toBe('users/u-1/files/');
    expect(myFileKey('u-1', 'notes.md')).toBe('users/u-1/files/notes.md');
    expect(myFileKey('u-1', '../../u-2/files/secret.txt')).toBe(
      'users/u-1/files/u-2/files/secret.txt'
    );
  });

  test('paths keep their folders but never leave the user’s files', () => {
    expect(myFileKey('u-1', 'project/minutes/1.md')).toBe(
      'users/u-1/files/project/minutes/1.md'
    );
    expect(sanitizeFilePath('a/./b/../c\\d.md')).toBe('a/b/c/d.md');
    expect(sanitizeFilePath('../..')).toBe('');
    expect(myFileKey('u-1', '..')).toBe('users/u-1/files/file');
    expect(myFolderKey('u-1', 'project/minutes')).toBe(
      'users/u-1/files/project/minutes/.keep'
    );
  });
});
