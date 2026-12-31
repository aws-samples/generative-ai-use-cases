import { act, renderHook, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import useSWRInfinite from 'swr/infinite';
import { describe, expect, it, vi } from 'vitest';
import usePagination from '../../src/hooks/usePagination';

describe('usePagination with cursor-only pages', () => {
  it('loads past a short page and reuses it while appending the next page', async () => {
    type Page = { data: string[]; lastEvaluatedKey?: string };
    const first = { data: ['recent chat'], lastEvaluatedKey: 'older' };
    const last = { data: ['old match'] };
    const fetchPage = vi.fn(async (key: string) =>
      key === 'first' ? first : last
    );
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
    );

    const { result } = renderHook(
      () => {
        const pages = useSWRInfinite<Page>(
          (index, previous) =>
            index === 0 ? 'first' : previous?.lastEvaluatedKey,
          fetchPage,
          { revalidateFirstPage: false }
        );
        return usePagination(pages);
      },
      { wrapper }
    );

    await waitFor(() => expect(result.current.flattenData).toEqual(first.data));
    expect(result.current.canLoadMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() =>
      expect(result.current.flattenData).toEqual([...first.data, ...last.data])
    );
    expect(result.current.canLoadMore).toBe(false);
    await act(async () => {
      await result.current.setSize(1);
    });
    expect(result.current.flattenData).toEqual(first.data);

    await act(async () => {
      await result.current.setSize(2);
    });
    expect(result.current.flattenData).toEqual([...first.data, ...last.data]);
    expect(fetchPage.mock.calls).toEqual([['first'], ['older']]);
    await act(async () => {
      await result.current.mutate([{ data: ['remaining chat'] }], false);
    });
    expect(result.current.size).toBe(2);
    expect(result.current.canLoadMore).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });
});
