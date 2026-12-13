import { App, Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { Auth } from '../../lib/construct/auth';
import { stackInputSchema } from '../../lib/stack-input';

const clientOf = (refreshTokenValidityDays?: number | null) => {
  const stack = new Stack(new App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });
  new Auth(stack, 'Auth', {
    selfSignUpEnabled: true,
    samlAuthEnabled: false,
    refreshTokenValidityDays,
  });
  const clients = Template.fromStack(stack).findResources(
    'AWS::Cognito::UserPoolClient'
  );
  return Object.values(clients)[0].Properties;
};

describe('How long a sign-in lasts', () => {
  it("keeps Cognito's default (30 days) when unset", () => {
    const client = clientOf();
    expect(client.RefreshTokenValidity).toBeUndefined();
    expect(client.IdTokenValidity).toBe(1440);
  });

  it('sets the refresh token validity in days', () => {
    const client = clientOf(1);
    expect(client.RefreshTokenValidity).toBe(1440);
    expect(client.TokenValidityUnits).toEqual({
      IdToken: 'minutes',
      RefreshToken: 'minutes',
    });
  });

  it('accepts whole days from 1 to 3650', () => {
    const parse = (days: number) =>
      stackInputSchema.safeParse({ cognitoRefreshTokenValidityDays: days })
        .success;
    expect(parse(1)).toBe(true);
    expect(parse(3650)).toBe(true);
    expect(parse(0)).toBe(false);
    expect(parse(0.5)).toBe(false);
    expect(parse(3651)).toBe(false);
  });
});
