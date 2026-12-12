import { App, Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Database } from '../../lib/construct/database';
import { stackInputSchema } from '../../lib/stack-input';

const tablesOf = (pointInTimeRecoveryDays?: number) => {
  const stack = new Stack(new App(), 'TestStack');
  new Database(stack, 'Database', { pointInTimeRecoveryDays });
  const tables = Template.fromStack(stack).findResources(
    'AWS::DynamoDB::Table'
  );
  const byId = (prefix: string) =>
    Object.entries(tables).find(([id]) => id.startsWith(prefix))![1].Properties;
  return { chat: byId('DatabaseTable'), stats: byId('DatabaseStatsTable') };
};

describe('Point-in-time recovery of the chat history', () => {
  it('is off by default', () => {
    expect(tablesOf().chat.PointInTimeRecoverySpecification).toBeUndefined();
  });

  it('is turned on for the chat history table with the given days', () => {
    const { chat, stats } = tablesOf(7);
    expect(chat.PointInTimeRecoverySpecification).toEqual({
      PointInTimeRecoveryEnabled: true,
      RecoveryPeriodInDays: 7,
    });
    // Only the chat history table
    expect(stats.PointInTimeRecoverySpecification).toBeUndefined();
  });

  it('accepts 1 to 35 days, as DynamoDB does', () => {
    const parse = (days: number) =>
      stackInputSchema.safeParse({ chatHistoryPointInTimeRecoveryDays: days })
        .success;
    expect(parse(1)).toBe(true);
    expect(parse(35)).toBe(true);
    expect(parse(0)).toBe(false);
    expect(parse(36)).toBe(false);
  });
});
