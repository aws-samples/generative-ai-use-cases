import { PreSignUpTriggerEvent } from 'aws-lambda';

const ALLOWED_SIGN_UP_EMAIL_DOMAINS_STR =
  process.env.ALLOWED_SIGN_UP_EMAIL_DOMAINS_STR;
const ALLOWED_SIGN_UP_EMAIL_DOMAINS: string[] = JSON.parse(
  ALLOWED_SIGN_UP_EMAIL_DOMAINS_STR!
);

// Determine if the email domain is allowed
const checkEmailDomain = (email: string): boolean => {
  // If the number of @ in the email address is not one, always allow it
  if (email.split('@').length !== 2) {
    return false;
  }

  // If the domain part of the email address matches any of the allowed domains, allow it
  // Otherwise, do not allow it
  // (If ALLOWED_SIGN_UP_EMAIL_DOMAINS is empty, always allow it)
  const domain = email.split('@')[1];
  return ALLOWED_SIGN_UP_EMAIL_DOMAINS.includes(domain);
};

/**
 * Cognito Pre Sign-up Lambda Trigger.
 *
 * Node.js 24 and later reject handlers that take a callback, so return the event
 * to allow the sign-up and throw to deny it.
 *
 * @param event - The event from Cognito.
 * @returns The event as is, when the sign-up is allowed.
 */
export const handler = async (
  event: PreSignUpTriggerEvent
): Promise<PreSignUpTriggerEvent> => {
  console.log('Received event:', JSON.stringify(event, null, 2));

  if (!checkEmailDomain(event.request.userAttributes.email)) {
    throw new Error('Invalid email domain');
  }
  return event;
};
