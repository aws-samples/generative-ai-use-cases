// Limits of Agent Builder skills, shared by the API and the web client.
//
// The name follows the Agent Skills specification that Strands Agents uses:
// lowercase letters, digits and single hyphens, not starting or ending with a
// hyphen. The agent activates a skill by this name.
export const AGENT_SKILL_NAME_MAX_LENGTH = 64;
export const AGENT_SKILL_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const AGENT_SKILL_DESCRIPTION_MAX_LENGTH = 1024;
export const AGENT_SKILL_INSTRUCTIONS_MAX_LENGTH = 50000;

// The descriptions of all the skills of an agent are put in its system prompt
// on every turn, so their total length is what limits the skills of an agent.
export const AGENT_SKILL_DESCRIPTIONS_TOTAL_MAX_LENGTH = 10000;

export const isValidAgentSkillName = (name: string): boolean =>
  name.length <= AGENT_SKILL_NAME_MAX_LENGTH &&
  AGENT_SKILL_NAME_PATTERN.test(name);

export const totalAgentSkillDescriptionLength = (
  skills: { description: string }[]
): number => skills.reduce((total, s) => total + s.description.length, 0);

// Optional SKILL.md fields that a GenU skill keeps, so that a skill exported
// from GenU carries what was imported. GenU does not act on them: they are
// not sent to the agent. allowed-tools is not kept, since a file must not
// widen what the agent may do.
//
// compatibility is limited by the Agent Skills specification; the others are
// limits of GenU (the specification asks for a short license).
export const AGENT_SKILL_LICENSE_MAX_LENGTH = 500;
export const AGENT_SKILL_COMPATIBILITY_MAX_LENGTH = 500;
export const AGENT_SKILL_METADATA_MAX_ENTRIES = 50;
export const AGENT_SKILL_METADATA_KEY_MAX_LENGTH = 100;
export const AGENT_SKILL_METADATA_VALUE_MAX_LENGTH = 1000;

export type AgentSkillAttributes = {
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

// YAML reads `version: 1.0` as a number; the specification wants strings
const metadataValue = (value: unknown): string | undefined =>
  typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : typeof value === 'string'
      ? value
      : undefined;

/**
 * The optional fields of a skill, from a SKILL.md frontmatter, a request or
 * an agent file. Empty and malformed fields are left out; the limits are
 * checked by isValidAgentSkillAttributes.
 */
export const pickAgentSkillAttributes = (
  value: unknown
): AgentSkillAttributes => {
  const source = (value ?? {}) as Record<string, unknown>;
  const license = text(source.license);
  const compatibility = text(source.compatibility);
  const metadata =
    source.metadata && typeof source.metadata === 'object'
      ? Object.fromEntries(
          Object.entries(source.metadata as Record<string, unknown>).flatMap(
            ([key, v]) => {
              const s = metadataValue(v);
              return key.trim() && s !== undefined ? [[key.trim(), s]] : [];
            }
          )
        )
      : {};
  return {
    ...(license && { license }),
    ...(compatibility && { compatibility }),
    ...(Object.keys(metadata).length > 0 && { metadata }),
  };
};

export const isValidAgentSkillAttributes = ({
  license,
  compatibility,
  metadata,
}: AgentSkillAttributes): boolean => {
  const entries = Object.entries(metadata ?? {});
  return (
    (license?.length ?? 0) <= AGENT_SKILL_LICENSE_MAX_LENGTH &&
    (compatibility?.length ?? 0) <= AGENT_SKILL_COMPATIBILITY_MAX_LENGTH &&
    entries.length <= AGENT_SKILL_METADATA_MAX_ENTRIES &&
    entries.every(
      ([key, value]) =>
        key.length <= AGENT_SKILL_METADATA_KEY_MAX_LENGTH &&
        value.length <= AGENT_SKILL_METADATA_VALUE_MAX_LENGTH
    )
  );
};

/** Whether two skills have the same optional fields */
export const sameAgentSkillAttributes = (
  a: AgentSkillAttributes,
  b: AgentSkillAttributes
): boolean => {
  const key = (x: AgentSkillAttributes) => {
    const { license, compatibility, metadata } = pickAgentSkillAttributes(x);
    return JSON.stringify([
      license ?? null,
      compatibility ?? null,
      Object.entries(metadata ?? {}).sort(([k1], [k2]) =>
        k1 < k2 ? -1 : k1 > k2 ? 1 : 0
      ),
    ]);
  };
  return key(a) === key(b);
};
