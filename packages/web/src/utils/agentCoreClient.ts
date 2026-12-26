import { BedrockAgentCoreClient } from '@aws-sdk/client-bedrock-agentcore';
import { fromCognitoIdentityPool } from '@aws-sdk/credential-provider-cognito-identity';
import { getRegionFromArn } from './arnUtils';

const region = import.meta.env.VITE_APP_REGION as string;
const identityPoolId = import.meta.env.VITE_APP_IDENTITY_POOL_ID as string;
const userPoolId = import.meta.env.VITE_APP_USER_POOL_ID as string;

/** A client that calls an AgentCore Runtime as the user of the id token. */
export const createAgentCoreClient = (
  agentRuntimeArn: string,
  idToken: string
) =>
  new BedrockAgentCoreClient({
    region: getRegionFromArn(agentRuntimeArn) || region,
    credentials: fromCognitoIdentityPool({
      clientConfig: { region },
      identityPoolId,
      logins: {
        [`cognito-idp.${region}.amazonaws.com/${userPoolId}`]: idToken,
      },
    }),
  });
