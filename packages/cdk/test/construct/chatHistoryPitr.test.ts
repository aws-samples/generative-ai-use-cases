import { App, Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Database } from '../../lib/construct/database';

describe('Point-in-time recovery of the chat history', () => {
  it('is on for the chat history table, and only for it', () => {
    const stack = new Stack(new App(), 'TestStack');
    new Database(stack, 'Database');
    const tables = Template.fromStack(stack).findResources(
      'AWS::DynamoDB::Table'
    );
    const byId = (prefix: string) =>
      Object.entries(tables).find(([id]) => id.startsWith(prefix))![1]
        .Properties;

    expect(byId('DatabaseTable').PointInTimeRecoverySpecification).toEqual({
      PointInTimeRecoveryEnabled: true,
      RecoveryPeriodInDays: 35,
    });
    expect(
      byId('DatabaseStatsTable').PointInTimeRecoverySpecification
    ).toBeUndefined();
  });
});
