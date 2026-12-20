import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../src/hooks/useRagFile', () => ({
  default: () => ({ downloadDoc: vi.fn(), isS3Url: () => false }),
}));
vi.mock('../../src/hooks/useFileApi', () => ({
  default: () => ({ getFileDownloadSignedUrl: vi.fn() }),
}));

import Markdown from '../../src/components/Markdown';

const renderMarkdown = (md: string) =>
  render(
    <MemoryRouter>
      <Markdown>{md}</Markdown>
    </MemoryRouter>
  ).container;

const texOf = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll('annotation[encoding="application/x-tex"]')
  ).map((node) => node.textContent);

// The text outside the rendered formulas
const proseOf = (container: HTMLElement) => {
  const clone = container.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.katex').forEach((node) => node.remove());
  return clone.textContent ?? '';
};

// Shaped like a reply from gpt-oss-120b on Bedrock
const LATEX_DELIMITERS =
  'Complete the square of \\( ax^2+bx+c=0 \\).\n\n\\[\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n\\]\n\nDone.';

describe('Markdown math', () => {
  it('renders \\( \\) and \\[ \\] as KaTeX', () => {
    const container = renderMarkdown(LATEX_DELIMITERS);
    expect(texOf(container)).toEqual([
      'ax^2+bx+c=0',
      'x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}',
    ]);
    expect(container.querySelectorAll('.katex-display')).toHaveLength(1);
    expect(proseOf(container)).not.toMatch(/\\frac|\(\s*ax|^\[$/m);
  });

  it('renders a \\[ \\] block whose formula starts on the opening line', () => {
    // Shaped like a reply from Nova Pro
    const container = renderMarkdown(
      '\\[ |x| = \\begin{cases}\nx & x \\geq 0 \\\\\n-x & x < 0\n\\end{cases} \\]\n\nNext \\(y\\).'
    );
    expect(container.querySelectorAll('.katex-display')).toHaveLength(1);
    expect(container.querySelector('.katex-error')).toBeNull();
    expect(texOf(container)).toContain('y');
  });

  it('renders $$ blocks', () => {
    const container = renderMarkdown('Area:\n\n$$\n\\pi r^2\n$$');
    expect(texOf(container)).toEqual(['\\pi r^2']);
  });

  it('shows prices as text, not as a formula', () => {
    const container = renderMarkdown('Plans at $20 and $200 a month.');
    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toBe('Plans at $20 and $200 a month.');
  });

  it('keeps a price next to a formula as text', () => {
    const container = renderMarkdown('Pay $100, then compute \\(x^2\\).');
    expect(texOf(container)).toEqual(['x^2']);
    expect(proseOf(container)).toContain('Pay $100, then compute');
  });

  it('keeps an escaped bracket in prose as text', () => {
    const container = renderMarkdown('The first item is arr\\[0\\].');
    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toBe('The first item is arr[0].');
  });

  it('keeps a table cell whole when its math writes the absolute value with \\lvert', () => {
    const container = renderMarkdown(
      '| name | formula | note |\n|---|---|---|\n| C-S | \\(\\lvert u \\cdot v \\rvert \\leq \\|u\\|\\|v\\|\\) | equal when parallel |'
    );
    const cells = container.querySelectorAll('tbody td');
    expect(cells).toHaveLength(3);
    expect(cells[1].querySelector('.katex-error')).toBeNull();
    expect(texOf(container)).toEqual([
      '\\lvert u \\cdot v \\rvert \\leq \\|u\\|\\|v\\|',
    ]);
    expect(cells[2].textContent).toBe('equal when parallel');
  });

  it('shows the delimiters in a code block as written', () => {
    const container = renderMarkdown('```latex\n\\(x\\)\n```');
    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toContain('\\(x\\)');
  });
});
