import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MyFile } from 'generative-ai-use-cases';
import AttachFileMenu from '../../../src/components/AttachFileMenu';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

const REPORT: MyFile = {
  uri: 's3://file-bucket/users/a/agent-outputs/u1/report.csv',
  name: 'report.csv',
  kind: 'agentOutput',
  size: 9,
  lastModified: '2026-12-01T00:00:00.000Z',
};

const listMyFiles = vi.fn();
const getFileDownloadSignedUrl = vi.fn();
vi.mock('../../../src/hooks/useFileApi', () => ({
  default: () => ({ listMyFiles, getFileDownloadSignedUrl }),
}));

// file-type reads a stream, which jsdom's File does not give
vi.mock('../../../src/utils/MediaUtils', () => ({
  getMimeTypeFromFileHeader: async () => 'text/csv',
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const renderMenu = () => {
  const onFiles = vi.fn();
  render(
    <AttachFileMenu
      accept={['.csv']}
      uploading={false}
      hasFiles={false}
      onFiles={onFiles}
    />
  );
  return { onFiles };
};

const openMyFiles = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'inputs.attachment' }));
  fireEvent.click(await screen.findByText('my_files.from_my_files'));
};

describe('AttachFileMenu', () => {
  beforeEach(() => {
    listMyFiles.mockImplementation((enabled: boolean) => ({
      data: enabled ? { files: [REPORT], truncated: false } : undefined,
      error: undefined,
      isLoading: false,
    }));
    getFileDownloadSignedUrl.mockResolvedValue('https://signed/report.csv');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('hides the button tooltip while the menu is open', async () => {
    renderMenu();
    const button = screen.getByRole('button', { name: 'inputs.attachment' });
    const tooltip = button.closest('.group')!;
    expect(tooltip.className).not.toContain('[&>div:first-child]:hidden');
    fireEvent.click(button);
    await screen.findByText('my_files.from_my_files');
    expect(tooltip.className).toContain('[&>div:first-child]:hidden');
  });

  it('lists My Files only once the dialog is opened', async () => {
    renderMenu();
    expect(listMyFiles).toHaveBeenLastCalledWith(false);
    await openMyFiles();
    expect(listMyFiles).toHaveBeenLastCalledWith(true);
    expect(
      await screen.findByRole('checkbox', { name: 'report.csv' })
    ).toBeTruthy();
  });

  it('attaches a chosen file as a file of the same name', async () => {
    // A jsdom Blob: jsdom's File does not read the Blob of Node's Response
    const fetchMock = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['a,b\n1,2\n']),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const { onFiles } = renderMenu();
    await openMyFiles();

    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'report.csv' })
    );
    fireEvent.click(screen.getByText('my_files.attach'));

    await waitFor(() => expect(onFiles).toHaveBeenCalled());
    expect(getFileDownloadSignedUrl).toHaveBeenCalledWith(REPORT.uri);
    expect(fetchMock).toHaveBeenCalledWith('https://signed/report.csv');
    const [files] = onFiles.mock.calls[0] as [File[]];
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('report.csv');
    expect(files[0].type).toBe('text/csv');
    expect(await files[0].text()).toBe('a,b\n1,2\n');
    await waitFor(() =>
      expect(screen.queryByText('my_files.title')).toBeNull()
    );
  });

  it('keeps the dialog open and says so when a file cannot be fetched', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 403 }))
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { onFiles } = renderMenu();
    await openMyFiles();

    fireEvent.click(
      await screen.findByRole('checkbox', { name: 'report.csv' })
    );
    fireEvent.click(screen.getByText('my_files.attach'));

    expect(await screen.findByText('my_files.attach_error')).toBeTruthy();
    expect(onFiles).not.toHaveBeenCalled();
    expect(screen.getByText('my_files.title')).toBeTruthy();
  });
});
