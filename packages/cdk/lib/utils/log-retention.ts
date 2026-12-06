import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import { z } from 'zod';

// The retention periods CloudWatch Logs accepts, in days
export const LOG_RETENTION_DAYS = Object.values(RetentionDays).filter(
  (days): days is RetentionDays =>
    typeof days === 'number' && days !== RetentionDays.INFINITE
);

/** A parameter that takes one of the retention periods of CloudWatch Logs */
export const logRetentionDays = () =>
  z.number().refine((days) => LOG_RETENTION_DAYS.includes(days), {
    message: `must be a retention period CloudWatch Logs accepts (${LOG_RETENTION_DAYS.join(', ')})`,
  });
