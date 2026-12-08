import yaml from 'js-yaml';
import { AgentSkillContent } from 'generative-ai-use-cases';
import { pickAgentSkillAttributes } from '@generative-ai-use-cases/common';

/** The file name Agent Skills give a skill (inside a folder named after it) */
export const SKILL_FILE_NAME = 'SKILL.md';

export class SkillFileError extends Error {}

/**
 * A skill as SKILL.md, the Agent Skills format that Claude Code, Kiro,
 * AgentCore Harness and Skills over MCP read: YAML frontmatter with the name,
 * the description and the optional fields GenU keeps, then the instructions.
 */
export const toSkillFile = ({
  name,
  description,
  instructions,
  ...rest
}: AgentSkillContent): string =>
  `---\n${yaml.dump(
    { name, description, ...pickAgentSkillAttributes(rest) },
    { lineWidth: -1 }
  )}---\n\n${instructions.trim()}\n`;

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/;

/**
 * Read a SKILL.md. license, compatibility and metadata are kept so that the
 * skill can be exported again; allowed-tools is not, since a file must not
 * widen what the agent may do. Fields outside the specification are dropped.
 *
 * The name and the lengths are left to the form, which shows what to fix.
 */
export const fromSkillFile = (text: string): AgentSkillContent => {
  const match = text.replace(/^\uFEFF/, '').match(FRONTMATTER);
  if (!match) throw new SkillFileError('The file has no frontmatter');
  let front: unknown;
  try {
    // Every value is read as written: `version: 1.0` stays "1.0", not 1
    front = yaml.load(match[1], { schema: yaml.FAILSAFE_SCHEMA });
  } catch {
    throw new SkillFileError('The frontmatter is not valid YAML');
  }
  const fields = (front ?? {}) as Record<string, unknown>;
  const { name, description } = fields;
  if (typeof name !== 'string' || typeof description !== 'string') {
    throw new SkillFileError('The frontmatter needs a name and a description');
  }
  return {
    name: name.trim(),
    description: description.trim(),
    instructions: match[2].trim(),
    ...pickAgentSkillAttributes(fields),
  };
};

/** Save the skill as SKILL.md through the browser */
export const downloadSkillFile = (skill: AgentSkillContent): void => {
  const url = URL.createObjectURL(
    new Blob([toSkillFile(skill)], { type: 'text/markdown' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = SKILL_FILE_NAME;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
