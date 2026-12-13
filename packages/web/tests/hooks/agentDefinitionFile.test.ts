import { describe, it, expect } from 'vitest';

// The names here stand in for what a user would call an agent, and a
// Japanese one is the case worth covering: it has to survive being written
// to a file and read back.
/* eslint-disable i18nhelper/no-jp-string */
import {
  toPortableAgent,
  fromPortableAgent,
  planSkillImport,
  isImportCandidate,
  agentFileName,
  applyImportedAgent,
} from '../../src/utils/agentDefinitionFile';

const complete = {
  name: '書類作成エージェント',
  description: 'Officeツールを使って文書を作成する',
  systemPrompt: 'あなたは書類作成エージェントです。',
  modelId: 'global.anthropic.claude-sonnet-4-6',
  mcpServers: ['powerpoint', 'excel'],
  codeExecutionEnabled: true,
  webSearchEnabled: true,
  documentSearchEnabled: true,
};

describe('writing an agent out', () => {
  it('keeps what describes the agent', () => {
    expect(toPortableAgent(complete)).toEqual(complete);
  });

  // The id, the owner and the star count belong to the copy it was read
  // from; carrying them would claim something about whoever imports it.
  it('leaves behind what belongs to the original', () => {
    const written = toPortableAgent({
      ...complete,
      agentId: 'abc',
      createdByEmail: 'someone@example.com',
      isPublic: true,
    } as never);
    expect(written).not.toHaveProperty('agentId');
    expect(written).not.toHaveProperty('createdByEmail');
    expect(written).not.toHaveProperty('isPublic');
  });

  it('fills in what an incomplete agent leaves out', () => {
    expect(toPortableAgent({ name: 'x', systemPrompt: 'y' })).toEqual({
      name: 'x',
      description: '',
      systemPrompt: 'y',
      modelId: '',
      mcpServers: [],
      codeExecutionEnabled: false,
      webSearchEnabled: false,
      documentSearchEnabled: false,
    });
  });
});

describe('reading an agent in', () => {
  it('reads back what it wrote', () => {
    expect(fromPortableAgent(JSON.parse(JSON.stringify(complete)))).toEqual(
      complete
    );
  });

  // The file comes from outside, so a field of the wrong type must not reach
  // the form and fail somewhere further from the cause.
  it('ignores fields that are not the shape they should be', () => {
    const read = fromPortableAgent({
      name: 'x',
      systemPrompt: 'y',
      description: 42,
      mcpServers: 'powerpoint',
      codeExecutionEnabled: 'true',
    });
    expect(read.description).toBe('');
    expect(read.mcpServers).toEqual([]);
    expect(read.codeExecutionEnabled).toBe(false);
  });

  it('drops entries in the server list that are not names', () => {
    const read = fromPortableAgent({
      name: 'x',
      systemPrompt: 'y',
      mcpServers: ['excel', 3, null, 'word'],
    });
    expect(read.mcpServers).toEqual(['excel', 'word']);
  });

  it('refuses something that is not an agent at all', () => {
    for (const junk of [null, 'a string', 42, [], {}, { unrelated: 1 }]) {
      expect(() => fromPortableAgent(junk)).toThrow();
    }
  });

  // codeExecutionEnabled decides whether the agent may run code, so anything
  // short of a literal true is false.
  it('only enables code execution on a real true', () => {
    const on = (value: unknown) =>
      fromPortableAgent({
        name: 'x',
        systemPrompt: 'y',
        codeExecutionEnabled: value,
      }).codeExecutionEnabled;
    expect(on(true)).toBe(true);
    expect(on('true')).toBe(false);
    expect(on(1)).toBe(false);
  });

  // Web search sends queries outside the conversation, so it is treated the
  // same way, and a file written before the option existed reads as off.
  it('only enables web search on a real true', () => {
    const on = (value: unknown) =>
      fromPortableAgent({
        name: 'x',
        systemPrompt: 'y',
        webSearchEnabled: value,
      }).webSearchEnabled;
    expect(on(true)).toBe(true);
    expect(on('true')).toBe(false);
    expect(on(undefined)).toBe(false);
  });

  // A file written before document search existed reads as off (#1870)
  it('only enables document search on a real true', () => {
    const on = (value: unknown) =>
      fromPortableAgent({
        name: 'x',
        systemPrompt: 'y',
        documentSearchEnabled: value,
      }).documentSearchEnabled;
    expect(on(true)).toBe(true);
    expect(on('true')).toBe(false);
    expect(on(undefined)).toBe(false);
  });
});

describe('naming the file', () => {
  it('names it after the agent', () => {
    expect(agentFileName('書類作成エージェント')).toBe(
      '書類作成エージェント.json'
    );
  });

  it('drops characters a filesystem would refuse', () => {
    expect(agentFileName('a/b:c*?"<>|d')).toBe('abcd.json');
  });

  it('falls back when the name says nothing', () => {
    expect(agentFileName('')).toBe('agent.json');
    expect(agentFileName('///')).toBe('agent.json');
  });
});

describe('filling the form from an import', () => {
  const available = ['global.anthropic.claude-sonnet-4-6', 'amazon.nova-pro'];

  // Importing over a shared agent and saving must not quietly stop sharing it.
  it('keeps the sharing settings of the agent being edited', () => {
    const { form } = applyImportedAgent({
      portable: complete,
      current: { isPublic: true, tags: ['sales', 'docs'] },
      availableModels: available,
    });
    expect(form.isPublic).toBe(true);
    expect(form.tags).toEqual(['sales', 'docs']);
    expect(form.systemPrompt).toBe(complete.systemPrompt);
  });

  it('starts private and untagged when there is nothing to keep', () => {
    const { form } = applyImportedAgent({
      portable: complete,
      current: null,
      availableModels: available,
    });
    expect(form.isPublic).toBe(false);
    expect(form.tags).toEqual([]);
  });

  it('keeps a model this deployment offers', () => {
    const result = applyImportedAgent({
      portable: complete,
      availableModels: available,
    });
    expect(result.form.modelId).toBe(complete.modelId);
    expect(result.unavailableModelId).toBeNull();
  });

  // A file from another deployment may name a model this one cannot run.
  it('replaces a model this deployment does not offer, and says so', () => {
    const result = applyImportedAgent({
      portable: { ...complete, modelId: 'some.other-model' },
      availableModels: available,
    });
    expect(result.form.modelId).toBe(available[0]);
    expect(result.unavailableModelId).toBe('some.other-model');
  });

  it('falls back without a notice when the file names no model', () => {
    const result = applyImportedAgent({
      portable: { ...complete, modelId: '' },
      availableModels: available,
    });
    expect(result.form.modelId).toBe(available[0]);
    expect(result.unavailableModelId).toBeNull();
  });
});

describe('skills in the file', () => {
  const skill = (name: string, instructions = 'Do it this way.') => ({
    name,
    description: `Use for ${name}`,
    instructions,
  });

  it('writes the skills with their content, and nothing else about them', () => {
    const written = toPortableAgent(complete, [
      { ...skill('weekly-report'), skillId: 's1' } as never,
    ]);
    expect(written.skills).toEqual([skill('weekly-report')]);
  });

  it('leaves the field out for an agent without skills', () => {
    expect(toPortableAgent(complete)).not.toHaveProperty('skills');
    expect(toPortableAgent(complete, [])).not.toHaveProperty('skills');
  });

  it('reads back the skills it wrote', () => {
    const file = JSON.parse(
      JSON.stringify(toPortableAgent(complete, [skill('weekly-report')]))
    );
    expect(fromPortableAgent(file).skills).toEqual([skill('weekly-report')]);
  });

  it('carries license, compatibility and metadata both ways', () => {
    const full = {
      ...skill('pdf'),
      license: 'MIT',
      compatibility: 'Needs Python',
      metadata: { author: 'sales' },
    };
    const file = JSON.parse(JSON.stringify(toPortableAgent(complete, [full])));
    expect(file.skills).toEqual([full]);
    expect(fromPortableAgent(file).skills).toEqual([full]);
  });

  it('drops a skill whose optional fields are over the limits', () => {
    const read = fromPortableAgent({
      name: 'A',
      skills: [
        { ...skill('long-license'), license: 'x'.repeat(501) },
        { ...skill('ok'), metadata: { author: 'a', nested: { x: 1 } } },
      ],
    });
    // An object in the metadata is not a string: it is left out, not refused
    expect(read.skills).toEqual([
      { ...skill('ok'), metadata: { author: 'a' } },
    ]);
  });

  it('tells a file without skills apart from one with none', () => {
    expect(fromPortableAgent({ name: 'A' })).not.toHaveProperty('skills');
    expect(fromPortableAgent({ name: 'A', skills: [] }).skills).toEqual([]);
  });

  it('drops skills this deployment would refuse, and repeated names', () => {
    const read = fromPortableAgent({
      name: 'A',
      skills: [
        skill('ok'),
        skill('Not-Valid'),
        { name: 'no-text', description: 'x' },
        { ...skill('blank'), instructions: '   ' },
        { ...skill('too-long'), description: 'x'.repeat(1025) },
        'not a skill',
        skill('ok', 'A second one with the same name'),
      ],
    });
    expect(read.skills).toEqual([skill('ok')]);
  });

  describe('planSkillImport', () => {
    const mine = [
      { skillId: 's1', name: 'same' },
      { skillId: 's2', name: 'changed' },
      { skillId: 's3', name: 'changed-2' },
    ];
    const contents = [skill('same'), skill('changed', 'Old way.')];

    it('reuses a skill with the same name and content, and creates new ones', () => {
      expect(
        planSkillImport([skill('same'), skill('fresh')], mine, contents)
      ).toEqual([
        { kind: 'reuse', skillId: 's1', name: 'same' },
        { kind: 'create', skill: skill('fresh') },
      ]);
    });

    it('never overwrites a skill whose content differs: it takes a free name', () => {
      expect(
        planSkillImport([skill('changed', 'New way.')], mine, contents)
      ).toEqual([
        {
          kind: 'create',
          skill: { ...skill('changed', 'New way.'), name: 'changed-3' },
        },
      ]);
    });

    it('reuses a copy made by an earlier import, so importing again adds nothing', () => {
      expect(
        planSkillImport(
          [skill('changed', 'New way.')],
          [...mine, { skillId: 's4', name: 'changed-3' }],
          [...contents, { ...skill('changed', 'New way.'), name: 'changed-3' }]
        )
      ).toEqual([{ kind: 'reuse', skillId: 's4', name: 'changed-3' }]);
    });

    it('takes a skill with other metadata for different content', () => {
      expect(
        planSkillImport(
          [{ ...skill('same'), metadata: { version: '2' } }],
          mine,
          contents
        )
      ).toEqual([
        {
          kind: 'create',
          skill: {
            ...skill('same'),
            metadata: { version: '2' },
            name: 'same-2',
          },
        },
      ]);
    });

    it('does not take a skill of another name for a copy', () => {
      expect(isImportCandidate('changed-2', 'changed')).toBe(true);
      expect(isImportCandidate('changed', 'changed')).toBe(true);
      expect(isImportCandidate('other-2', 'changed')).toBe(false);
      expect(isImportCandidate('changed-two', 'changed')).toBe(false);
      expect(isImportCandidate('c-2', 'changed')).toBe(false);
      // A long name cut short for the number still counts
      const long = 'a'.repeat(63) + 'b';
      expect(isImportCandidate('a'.repeat(62) + '-2', long)).toBe(true);
    });

    it('keeps a new name within 64 characters and valid', () => {
      const long = 'a'.repeat(63) + 'b';
      const [step] = planSkillImport(
        [skill(long, 'Different.')],
        [{ skillId: 's9', name: long }],
        [skill(long)]
      );
      expect(step).toEqual({
        kind: 'create',
        skill: { ...skill(long, 'Different.'), name: 'a'.repeat(62) + '-2' },
      });
    });
  });
});
