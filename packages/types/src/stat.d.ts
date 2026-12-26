export interface TokenUsageStats {
  date: string;
  userId: string;
  // Execution count statistics
  executions: {
    overall: number;
    [key: string]: number; // model#{modelId} or usecase#{usecase}
  };
  // Input token statistics
  inputTokens: {
    overall: number;
    [key: string]: number;
  };
  // Output token statistics
  outputTokens: {
    overall: number;
    [key: string]: number;
  };
  // Cache read input token statistics
  cacheReadInputTokens: {
    overall: number;
    [key: string]: number;
  };
  // Cache write input token statistics
  cacheWriteInputTokens: {
    overall: number;
    [key: string]: number;
  };
  /**
   * Estimated cost (USD, list prices) of the priced models: `overall` and
   * `model#{modelId}`. Added by the API; not stored.
   */
  estimatedCostUsd?: {
    overall: number;
    [key: string]: number;
  };
}

export interface GetTokenUsageEvent {
  queryStringParameters?: {
    yearMonth?: string;
    modelId?: string;
    usecase?: string;
    startDate?: string;
    endDate?: string;
  };
  requestContext: {
    authorizer: {
      claims: {
        'cognito:username': string;
        [key: string]: string | undefined;
      };
    };
  };
}

/** One user's totals over the requested period (the `overall` values). */
export interface UserTokenUsageTotals {
  userId: string;
  /** From Cognito; missing when the user no longer exists or was not looked up. */
  email?: string;
  executions: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheWriteInputTokens: number;
  /** Cost of the user's priced models only. */
  estimatedCostUsd: number;
  /** Last day (YYYY-MM-DD) with usage in the period. */
  lastActiveDate: string;
}

/** `GET /admin/token-usage`: every user's usage over a date range. */
export interface GetAdminTokenUsageResponse {
  /** Per day, all users added together (`userId` is `*`). */
  daily: TokenUsageStats[];
  /** Per user, sorted by all four token kinds added together, largest first. */
  users: UserTokenUsageTotals[];
  /** Per model, largest estimated cost (then tokens) first. */
  models: ModelTokenUsageTotals[];
  /** Total estimated cost of the priced models. */
  estimatedCostUsd: number;
  /** Date of the list prices (YYYY-MM-DD). */
  pricingDate: string;
  /** How many people use GenU and keep using it, over the same period. */
  adoption: AdoptionStats;
}

/** One day or week of `AdoptionStats.series`. */
export interface AdoptionPeriod {
  /** First and last day (YYYY-MM-DD, inclusive). The oldest week may be shorter. */
  startDate: string;
  endDate: string;
  /** Users with usage in the period. */
  users: number;
  /** Of them, users who also had usage in the 7 days before the period. */
  returningUsers: number;
}

/** Whether the users of the week before the last 7 days came back in them. */
export interface AdoptionRetention {
  /** Users with usage in the 7 days before the last 7 days of the period. */
  previousUsers: number;
  /** Of them, users who also had usage in the last 7 days. */
  retainedUsers: number;
}

/** How many users one use case had in the period and in each half of it. */
export interface UsecaseAdoption {
  usecase: string;
  users: number;
  firstHalfUsers: number;
  secondHalfUsers: number;
}

/**
 * Counts of users, from the same per-user daily records as the token usage
 * (so the same scope: no Bedrock Agents, images or videos).
 */
export interface AdoptionStats {
  /** Users in the user pool (Cognito's estimate); missing when it could not be read. */
  registeredUsers?: number;
  /** Users with usage in the period. */
  activeUsers: number;
  /** Days for up to 14 days, otherwise 7-day weeks counted back from the end date. */
  granularity: 'day' | 'week';
  series: AdoptionPeriod[];
  retention: AdoptionRetention;
  /** Most users first. */
  usecases: UsecaseAdoption[];
}

/** List price of a model, USD per 1,000 tokens (on-demand). */
export interface ModelPrice {
  inputPer1k: number;
  outputPer1k: number;
  cacheReadPer1k?: number;
  cacheWritePer1k?: number;
}

/** A model's prices in one Region. */
export interface ModelPrices {
  /** In-Region and geographic cross-Region inference (us., jp., ...). */
  regional?: ModelPrice;
  /** Global cross-Region inference (global.). */
  global?: ModelPrice;
}

/** Usage and estimated cost of one model over the period. */
export interface ModelTokenUsageTotals {
  modelId: string;
  executions: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheWriteInputTokens: number;
  /** Missing when GenU has no list price for the model. */
  estimatedCostUsd?: number;
}
