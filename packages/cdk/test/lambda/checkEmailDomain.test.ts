import { PreSignUpTriggerEvent } from 'aws-lambda';

process.env.ALLOWED_SIGN_UP_EMAIL_DOMAINS_STR = JSON.stringify(['example.com']);

import { handler } from '../../lambda/checkEmailDomain';

const createEvent = (
  email: string,
  triggerSource: PreSignUpTriggerEvent['triggerSource'] = 'PreSignUp_SignUp'
): PreSignUpTriggerEvent => ({
  version: '1',
  region: 'us-east-1',
  userPoolId: 'us-east-1_example',
  userName: 'user',
  callerContext: { awsSdkVersion: '3', clientId: 'client' },
  triggerSource,
  request: { userAttributes: { email } },
  response: {
    autoConfirmUser: false,
    autoVerifyEmail: false,
    autoVerifyPhone: false,
  },
});

describe('checkEmailDomain Lambda handler', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('does not take a callback, which Node.js 24 rejects', () => {
    expect(handler.length).toBeLessThan(3);
  });

  test.each(['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser'] as const)(
    'returns the event for an allowed domain (%s)',
    async (triggerSource) => {
      const event = createEvent('user@example.com', triggerSource);
      await expect(handler(event)).resolves.toBe(event);
    }
  );

  test.each(['user@example.org', 'user', 'user@example.com@example.com'])(
    'rejects %s',
    async (email) => {
      await expect(handler(createEvent(email))).rejects.toThrow(
        'Invalid email domain'
      );
    }
  );
});
