import { IConstruct } from 'constructs';

/**
 * Constructs whose resources stay when the GenU stack is deleted. The stack
 * makes every other resource DESTROY (`DeletionPolicySetter` in
 * create-stacks.ts), which leaves these with the removal policy they set.
 */
const kept = new WeakSet<IConstruct>();

export const keepOnStackDeletion = (construct: IConstruct): void => {
  kept.add(construct);
};

/** True when the construct or one of its scopes is kept. */
export const isKeptOnStackDeletion = (construct: IConstruct): boolean =>
  construct.node.scopes.some((scope) => kept.has(scope));
