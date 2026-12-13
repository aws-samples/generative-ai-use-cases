import { translations } from '@aws-amplify/ui-react';

// The sign-in screen (Amplify UI's Authenticator) has its own translations,
// for fewer languages than the app: Vietnamese, for one, is not among them.
// Use the app's language where Amplify UI has it, and English otherwise.
export const authenticatorLanguage = (appLanguage?: string): string =>
  appLanguage && appLanguage in translations ? appLanguage : 'en';
