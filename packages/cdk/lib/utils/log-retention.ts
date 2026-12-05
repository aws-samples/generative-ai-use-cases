import { RetentionDays } from 'aws-cdk-lib/aws-logs';

// The retention periods CloudWatch Logs accepts, in days
export const LOG_RETENTION_DAYS = Object.values(RetentionDays).filter(
  (days): days is RetentionDays =>
    typeof days === 'number' && days !== RetentionDays.INFINITE
);

export const isLogRetentionDays = (days: number): boolean =>
  LOG_RETENTION_DAYS.includes(days as RetentionDays);
