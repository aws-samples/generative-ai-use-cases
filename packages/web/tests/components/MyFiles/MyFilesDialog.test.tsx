import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MyFile } from 'generative-ai-use-cases';
import MyFilesDialog from '../../../src/components/MyFilesDialog';

// i18n: the key itself, followed by any values passed to it
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

// The dialog watches its size with ResizeObserver, which jsdom does not have
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const file = (name: string, kind: MyFile['kind'], day: number): MyFile => ({
  uri: `s3://b/users/a/${kind}/${name}`,
  name,
  kind,
  size: 1000,
  lastModified: new Date(Date.UTC(2026, 11, day)).toISOString(),
});

const FILES = [
  file('memo.docx', 'attachment', 1),
  file('report.xlsx', 'agentOutput', 3),
  file('photo.png', 'attachment', 2),
  file('demo.mp4', 'attachment', 4),
];
const ACCEPT = ['.docx', '.xlsx', '.png'];

const renderDialog = (props: Partial<Parameters<typeof MyFilesDialog>[0]>) => {
  const onAttach = vi.fn();
  render(
    <MyFilesDialog
      isOpen
      files={FILES}
      accept={ACCEPT}
      onAttach={onAttach}
      onDownload={vi.fn()}
      onClose={vi.fn()}
      {...props}
    />
  );
  return { onAttach };
};

const names = () =>
  screen.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'));

describe('MyFilesDialog', () => {
  it('lists the files newest first', () => {
    renderDialog({});
    expect(names()).toEqual([
      'demo.mp4',
      'report.xlsx',
      'photo.png',
      'memo.docx',
    ]);
  });

  it('filters by name and by kind', () => {
    renderDialog({});
    fireEvent.change(
      screen.getByPlaceholderText('my_files.search_placeholder'),
      { target: { value: 'PHOTO' } }
    );
    expect(names()).toEqual(['photo.png']);

    fireEvent.change(
      screen.getByPlaceholderText('my_files.search_placeholder'),
      { target: { value: '' } }
    );
    fireEvent.click(
      screen.getByRole('radio', { name: 'my_files.kind_agent_output' })
    );
    expect(names()).toEqual(['report.xlsx']);
  });

  it('says why a file this screen does not take cannot be chosen', () => {
    renderDialog({});
    const video = screen.getByRole('checkbox', { name: 'demo.mp4' });
    expect((video as HTMLInputElement).disabled).toBe(true);
    const row = video.closest('li')!;
    expect(within(row).getByText('my_files.not_accepted')).toBeTruthy();
    // It can still be downloaded
    expect(
      within(row).getByRole('button', {
        name: 'my_files.download_file {"name":"demo.mp4"}',
      })
    ).toBeTruthy();
  });

  it('sends a file too large to fetch to the computer instead', () => {
    const big = {
      ...file('long.png', 'attachment', 5),
      size: 101 * 1024 * 1024,
    };
    renderDialog({ files: [big] });
    const box = screen.getByRole('checkbox', { name: 'long.png' });
    expect((box as HTMLInputElement).disabled).toBe(true);
    expect(
      within(box.closest('li')!).getByText('my_files.too_large {"max":100}')
    ).toBeTruthy();
  });

  it('counts the chosen files, with no limit of its own', () => {
    renderDialog({});
    fireEvent.click(screen.getByRole('checkbox', { name: 'report.xlsx' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'photo.png' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'memo.docx' }));
    // How many a message takes is checked once the files are attached
    expect(screen.getByText('my_files.selected {"count":3}')).toBeTruthy();
  });

  it('attaches the chosen files, kept across filters', () => {
    const { onAttach } = renderDialog({});
    fireEvent.click(screen.getByRole('checkbox', { name: 'report.xlsx' }));
    fireEvent.click(
      screen.getByRole('radio', { name: 'my_files.kind_attachment' })
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'memo.docx' }));
    fireEvent.click(screen.getByText('my_files.attach'));

    expect(onAttach).toHaveBeenCalledWith([FILES[0], FILES[1]]);
  });

  it('cannot attach before a file is chosen', () => {
    renderDialog({});
    expect(
      (
        screen
          .getByText('my_files.attach')
          .closest('button') as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it('says when there are no files yet', () => {
    renderDialog({ files: [] });
    expect(screen.getByText('my_files.empty')).toBeTruthy();
  });

  it('says how many files it shows when there were more', () => {
    renderDialog({ truncated: true });
    expect(screen.getByText('my_files.truncated {"max":4}')).toBeTruthy();
  });

  it('says when the list could not be loaded', () => {
    renderDialog({ files: [], error: true });
    expect(screen.getByText('my_files.load_error')).toBeTruthy();
  });
});
