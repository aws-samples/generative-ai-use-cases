import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// i18n: return the key itself so assertions do not depend on translations
// i18n: the key itself, followed by any values passed to it
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));

vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: {
    modelIds: ['test.model-1'],
    modelDisplayName: (modelId: string) => modelId,
  },
}));

vi.mock('../../../src/components/agentBuilder/MCPServerManager', () => ({
  default: () => <div data-testid="mcp-server-manager" />,
}));

vi.mock('../../../src/hooks/useMCPServers', () => ({
  default: () => [],
}));

vi.mock('../../../src/hooks/usePromptGeneration', () => ({
  default: () => ({
    generatedPrompt: '',
    suggestedMCPServers: [],
    suggestedBuiltInTools: [],
    isGenerating: false,
    error: undefined,
    generate: vi.fn(),
    cancel: vi.fn(),
    reset: vi.fn(),
  }),
}));

import AgentForm from '../../../src/components/agentBuilder/AgentForm';

// jsdom lays nothing out: give every textarea the scroll height of a long prompt
const LONG_PROMPT_HEIGHT = 900;

describe('AgentForm system prompt', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(function () {
        return { observe: vi.fn(), disconnect: vi.fn() };
      })
    );
    vi.spyOn(
      HTMLTextAreaElement.prototype,
      'scrollHeight',
      'get'
    ).mockReturnValue(LONG_PROMPT_HEIGHT);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('grows to the whole prompt instead of scrolling inside it', () => {
    render(
      <AgentForm
        initialData={{ systemPrompt: 'line\n'.repeat(60) }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const prompt = screen.getByPlaceholderText(
      'agent_builder.enter_system_prompt'
    );
    expect(prompt.style.height).toBe(`${LONG_PROMPT_HEIGHT}px`);
    expect(prompt.style.overflowY).toBe('hidden');
  });

  it('keeps the description at the usual height limit', () => {
    render(<AgentForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const description = screen.getByPlaceholderText(
      'agent_builder.describe_agent'
    );
    expect(description.style.height).toBe('300px');
    expect(description.style.overflowY).toBe('auto');
  });
});

describe('AgentForm system prompt hint', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(function () {
        return { observe: vi.fn(), disconnect: vi.fn() };
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for the name and the description before the prompt can be generated', () => {
    render(<AgentForm onSave={vi.fn()} onCancel={vi.fn()} />);

    expect(
      screen.getByText('agent_builder.generate_needs_name_description')
    ).toBeTruthy();
  });

  it('says the prompt can be generated once the name and the description are in', () => {
    render(
      <AgentForm
        initialData={{ name: 'Support', description: 'Answers questions' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(
      screen.getByText('agent_builder.generate_from_name_description')
    ).toBeTruthy();
    expect(
      screen.queryByText('agent_builder.generate_needs_name_description')
    ).toBeNull();
  });

  it('says nothing once there is a prompt', () => {
    render(
      <AgentForm
        initialData={{
          name: 'Support',
          description: 'Answers questions',
          systemPrompt: 'Be helpful',
        }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(
      screen.queryByText('agent_builder.generate_from_name_description')
    ).toBeNull();
    expect(
      screen.queryByText('agent_builder.generate_needs_name_description')
    ).toBeNull();
  });
});

describe('AgentForm wide system prompt editor', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(function () {
        return { observe: vi.fn(), disconnect: vi.fn() };
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('edits the same prompt in a wide dialog', async () => {
    const onFormDataChange = vi.fn();
    render(
      <AgentForm
        initialData={{ name: 'Support', systemPrompt: 'Be helpful' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onFormDataChange={onFormDataChange}
      />
    );

    fireEvent.click(screen.getByTitle('agent_builder.expand_prompt'));

    const fields = await screen.findAllByDisplayValue('Be helpful');
    expect(fields).toHaveLength(2);

    fireEvent.change(fields[1], { target: { value: 'Be brief' } });

    // The form's own field shows what was written in the dialog
    expect(screen.getAllByDisplayValue('Be brief')).toHaveLength(2);
    expect(onFormDataChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ systemPrompt: 'Be brief' })
    );
  });

  it('stops showing the cursor line once the dialog is closed with Escape', async () => {
    render(
      <AgentForm
        initialData={{ systemPrompt: 'one\ntwo\nthree' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTitle('agent_builder.expand_prompt'));
    // The default text matcher folds the line breaks, so find the fields by
    // their placeholder
    await waitFor(() =>
      expect(
        screen.getAllByPlaceholderText('agent_builder.enter_system_prompt')
      ).toHaveLength(2)
    );
    const fields = screen.getAllByPlaceholderText(
      'agent_builder.enter_system_prompt'
    ) as HTMLTextAreaElement[];

    // The cursor at the start of "two" in the dialog
    fields[1].setSelectionRange(4, 4);
    fireEvent.select(fields[1]);
    expect(
      screen.getAllByText(
        'agent_builder.prompt_position {"line":2,"lines":3,"chars":13}'
      ).length
    ).toBeGreaterThan(0);

    // Escape closes the dialog without a blur event on its textarea
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });

    await waitFor(() =>
      expect(
        screen.getAllByPlaceholderText('agent_builder.enter_system_prompt')
      ).toHaveLength(1)
    );
    expect(
      screen.queryByText(
        'agent_builder.prompt_position {"line":2,"lines":3,"chars":13}'
      )
    ).toBeNull();
    expect(
      screen.getByText('agent_builder.prompt_length {"lines":3,"chars":13}')
    ).toBeTruthy();
  });
});

describe('AgentForm system prompt length', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(function () {
        return { observe: vi.fn(), disconnect: vi.fn() };
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows how many lines and characters the prompt has, an emoji as one', () => {
    render(
      <AgentForm
        initialData={{ systemPrompt: 'Role\n- Be polite 🙂\n- Cite' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(
      screen.getByText('agent_builder.prompt_length {"lines":3,"chars":25}')
    ).toBeTruthy();
  });

  it('counts an empty prompt as no lines', () => {
    render(<AgentForm onSave={vi.fn()} onCancel={vi.fn()} />);

    expect(
      screen.getByText('agent_builder.prompt_length {"lines":0,"chars":0}')
    ).toBeTruthy();
  });

  it('gives the prompt room around the text and between the lines', () => {
    render(<AgentForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const prompt = screen.getByPlaceholderText(
      'agent_builder.enter_system_prompt'
    );
    expect(prompt.className).toContain('px-3');
    expect(prompt.className).toContain('leading-relaxed');
  });

  it('shows the line of the cursor while the prompt has focus', () => {
    render(
      <AgentForm
        initialData={{ systemPrompt: 'one\ntwo\nthree' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const prompt = screen.getByPlaceholderText(
      'agent_builder.enter_system_prompt'
    ) as HTMLTextAreaElement;

    // The cursor at the start of "two"
    prompt.setSelectionRange(4, 4);
    fireEvent.select(prompt);
    expect(
      screen.getByText(
        'agent_builder.prompt_position {"line":2,"lines":3,"chars":13}'
      )
    ).toBeTruthy();

    fireEvent.blur(prompt);
    expect(
      screen.getByText('agent_builder.prompt_length {"lines":3,"chars":13}')
    ).toBeTruthy();
  });
});
