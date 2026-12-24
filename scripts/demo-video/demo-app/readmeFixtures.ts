// Fixtures for the README screenshots and the demo video: a typical product-feature spec set,
// the kind of work a BA or product owner writes, not tied to any one industry.
export interface DemoFileEntry {
  content: string;
  modifiedAt: string;
}

export const README_WORKSPACE = 'mobile-app-specs';
export const README_ACTIVE_PATH = 'specs/sign-up-and-login.md';

const SIGN_UP = `---
title: Sign-up and Login
status: In Review
priority: P1
owner: Linh Pham (Lead BA)
tags:
  - onboarding
  - login
  - mobile app
---

# Sign-up and Login

## 1. Overview

New customers create an account with their email address or Google, then log in on iPhone and Android.

> [!NOTE]
> Google login is in scope for release 1.0. Apple login and passkeys follow in release 1.1.

See [Password Rules](password-rules.md#password-requirements) for password checks and the [Glossary](reference/glossary.md) for terms.

## 2. User Stories

- **US-01 Sign up with email:** As a new customer, I want to sign up with my email address so that I can start using the app.
- **US-02 Log in with Google:** As a returning customer, I want to log in with my Google account so that I don't need another password.
- **US-03 Reset my password:** As a customer who forgot my password, I want a reset link by email so that I can get back in.

- [x] Agree the verification email wording with Marketing
- [ ] Confirm the minimum age with Legal
- [ ] Decide whether to remember the device after login

## 3. Business Rules

| ID | Rule | Limit | After the limit | Applies to | Message shown | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BR-01** | Failed login attempts | 5 tries | Lock for 15 min | Email login | Too many attempts. Try again later. | Security |
| **BR-02** | Verification code expiry | 10 min | Ask for a new code | Sign-up, reset | This code has expired. | Product |
| **BR-03** | Password reset emails | 3 per hour | Block new requests | Reset | Please check your inbox. | Security |
| **BR-04** | Stay logged in | 30 days | Ask to log in again | All logins | Please log in again. | Product |
| **BR-05** | Minimum age | 16 years | Stop sign-up | Sign-up | You must be 16 or older. | Legal |

## 4. Screens

![Sign-up and login screens](assets/login-screens.svg)

## 5. Sign-up Flow

\`\`\`mermaid
flowchart TD
    A[Open app] --> B{Choose method}
    B -->|Email| C[Enter email]
    B -->|Google| G[Google consent]
    C --> D[Enter 6-digit code]
    D --> E{Code valid?}
    E -->|No| C
    E -->|Yes| F[Create password]
    F --> H[Account ready]
    G --> H
\`\`\`

## 6. Login Sequence

\`\`\`mermaid
sequenceDiagram
    participant User
    participant App as Mobile App
    participant Auth as Login Service
    participant Mail as Email Service
    User->>App: Enter email and password
    App->>Auth: Check details
    Auth-->>App: Wrong password (try 1 of 5)
    User->>App: Tap "Forgot password"
    App->>Auth: Request reset link
    Auth->>Mail: Send reset email
    Mail-->>User: Reset link
\`\`\`

## 7. Data Model

\`\`\`mermaid
erDiagram
    CUSTOMER ||--o{ LOGIN_ATTEMPT : makes
    CUSTOMER ||--o{ SESSION : has
    CUSTOMER {
        string email
        date birth_date
        string sign_up_method
    }
    SESSION {
        string device
        date expires_on
    }
    LOGIN_ATTEMPT {
        date tried_at
        boolean succeeded
    }
\`\`\`

## 8. References

| Reference | Link | Owner |
| :--- | :--- | :--- |
| Login screen designs | [Design board](https://design.example.com/mobile-app/login) | Design |
| Password guidance | [Security standard](https://security.example.com/password-guidance) | Security |
`;

const PASSWORD_RULES = `---
title: Password Rules
status: Approved
priority: P1
tags:
  - login
  - security
---

# Password Rules

Checks applied whenever a customer creates or changes a password.

## Password requirements

<!-- @comment[open] kind="text" quote="pass all the checks below": Does this apply to customers who signed up with Google? They never set a password here.
  @reply: No. Google accounts skip these checks. I will add a note to the spec.
-->
Every new password must pass all the checks below before the account is saved:

| ID | Check | Requirement | If it fails |
| :--- | :--- | :--- | :--- |
| **PW-01** | Length | At least **10 characters** | Show the remaining characters needed |
| **PW-02** | Not a common password | Not on the blocked-password list | Ask for a less common password |
| **PW-03** | Not the email address | Must not contain the email name | Explain why and ask again |
| **PW-04** | Reuse | Not one of the last 3 passwords | Ask for a new password |

> [!TIP]
> Show the checks as a live checklist under the password box, so customers fix problems before they tap Continue.

## Out of scope

- Password expiry. Customers are not forced to change passwords on a schedule.
`;

const GLOSSARY = `---
title: Glossary
status: Approved
tags:
  - reference
---

# Glossary

| Term | Meaning |
| :--- | :--- |
| Verification code | A 6-digit code sent by email to prove the customer owns the address |
| Session | The period a customer stays logged in on one device |
| Lockout | A short block after too many failed login attempts |
`;

const PROFILE = `---
title: Profile Settings
status: Draft
priority: P2
tags:
  - profile
---

# Profile Settings

## Screen

\`\`\`text
┌────────────────────────────────────────────┐
│  Profile settings                  [ X ]   │
├────────────────────────────────────────────┤
│  Name                                      │
│  [ Linh Pham                          ]    │
│                                            │
│  Email                                     │
│  [ linh@example.com                   ]    │
│                                            │
│  [x] Email me about new sign-ins           │
│  [ ] Send me product news                  │
│                                            │
│                  [ Cancel ]  [ Save ]      │
└────────────────────────────────────────────┘
\`\`\`

## Acceptance criteria

\`\`\`gherkin
Scenario: Customer changes their email
  Given a logged-in customer
  When they enter a new email address
  Then a verification code is sent to the new address

Scenario: The new email is already used
  Given a logged-in customer
  When they enter an email that another account uses
  Then the app shows "This email is already in use"
\`\`\`
`;

const RELEASE_NOTES = `# Release Notes

## Release 1.0 (planned)
- Sign-up with email and Google.
- Password reset by email.
`;

export const README_FILES: Record<string, DemoFileEntry> = {
  'specs/sign-up-and-login.md': { modifiedAt: '2026-12-04T09:12:00Z', content: SIGN_UP },
  'specs/password-rules.md': { modifiedAt: '2026-12-03T15:40:00Z', content: PASSWORD_RULES },
  'specs/profile-settings.md': { modifiedAt: '2026-12-02T11:00:00Z', content: PROFILE },
  'specs/release-notes.md': { modifiedAt: '2026-12-04T09:10:00Z', content: RELEASE_NOTES },
  'specs/reference/glossary.md': { modifiedAt: '2026-11-28T10:00:00Z', content: GLOSSARY },
};

export const README_CHAT_PROMPT =
  'Make login stricter: lock accounts after 3 failed tries for 30 minutes, and let verification codes expire after 5 minutes.';

/** The AI assistant's edit: the files it changes, in order. The active spec is last. */
export const README_AI_EDITS: { path: string; content: string }[] = [
  {
    path: 'specs/release-notes.md',
    content: RELEASE_NOTES + '- Stricter login lockout and shorter verification codes.\n',
  },
  {
    path: 'specs/password-rules.md',
    content: PASSWORD_RULES.replace('At least **10 characters**', 'At least **12 characters**'),
  },
  {
    path: README_ACTIVE_PATH,
    content: SIGN_UP.replace(
      '| **BR-01** | Failed login attempts | 5 tries | Lock for 15 min |',
      '| **BR-01** | Failed login attempts | 3 tries | Lock for 30 min |'
    ).replace(
      '| **BR-02** | Verification code expiry | 10 min | Ask for a new code |',
      '| **BR-02** | Verification code expiry | 5 min | Ask for a new code |'
    ),
  },
];

export const README_AI_REPLY = 'Updated the login rules in 3 spec files.';

// Older versions differ in plain sentences and table cells, so the comparison reads cleanly.
const V2 = SIGN_UP.replace('then log in on iPhone and Android.', 'then log in on iPhone.').replace(
  '| **BR-04** | Stay logged in | 30 days |',
  '| **BR-04** | Stay logged in | 14 days |'
);
const V1 = V2.replace('| **BR-05** | Minimum age | 16 years |', '| **BR-05** | Minimum age | 18 years |');

export const README_HISTORY: Record<
  string,
  {
    commits: { hash: string; shortHash: string; subject: string; authorName: string; authorDate: string }[];
    versions: Record<string, string>;
  }
> = {
  [README_ACTIVE_PATH]: {
    commits: [
      { hash: 'a1c9e20', shortHash: 'a1c9e20', subject: 'Keep customers logged in for 30 days', authorName: 'Linh Pham', authorDate: '2026-12-03T15:20:00Z' },
      { hash: '7be41d3', shortHash: '7be41d3', subject: 'Clarify supported platforms', authorName: 'Minh Tran', authorDate: '2026-11-27T10:05:00Z' },
      { hash: '3f08c6a', shortHash: '3f08c6a', subject: 'First draft of sign-up spec', authorName: 'Linh Pham', authorDate: '2026-11-18T08:40:00Z' },
    ],
    versions: { a1c9e20: SIGN_UP, '7be41d3': V2, '3f08c6a': V1 },
  },
};

/** Two phone screens (sign-up and login), drawn as one landscape picture. */
export const README_SCREENS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="400" viewBox="0 0 840 400">
  <rect width="840" height="400" rx="16" fill="#eef2f7"/>
  <g font-family="Inter, Segoe UI, Arial, sans-serif">
    <g transform="translate(150 24)">
      <rect width="200" height="352" rx="26" fill="#0f172a"/>
      <rect x="8" y="8" width="184" height="336" rx="20" fill="#ffffff"/>
      <text x="24" y="58" font-size="17" font-weight="700" fill="#0f172a">Create account</text>
      <text x="24" y="78" font-size="10" fill="#64748b">Start with your email or Google</text>
      <rect x="24" y="96" width="152" height="34" rx="8" fill="#f1f5f9" stroke="#cbd5e1"/>
      <text x="34" y="117" font-size="10" fill="#94a3b8">Email address</text>
      <rect x="24" y="142" width="152" height="34" rx="8" fill="#2563eb"/>
      <text x="100" y="163" font-size="11" font-weight="600" fill="#fff" text-anchor="middle">Continue</text>
      <text x="100" y="198" font-size="9" fill="#94a3b8" text-anchor="middle">or</text>
      <rect x="24" y="210" width="152" height="34" rx="8" fill="#fff" stroke="#cbd5e1"/>
      <text x="100" y="231" font-size="11" font-weight="600" fill="#0f172a" text-anchor="middle">Continue with Google</text>
      <text x="100" y="318" font-size="9" fill="#64748b" text-anchor="middle">Already have an account? Log in</text>
    </g>
    <g transform="translate(490 24)">
      <rect width="200" height="352" rx="26" fill="#0f172a"/>
      <rect x="8" y="8" width="184" height="336" rx="20" fill="#ffffff"/>
      <text x="24" y="58" font-size="17" font-weight="700" fill="#0f172a">Enter your code</text>
      <text x="24" y="78" font-size="10" fill="#64748b">We sent 6 digits to your email</text>
      <g fill="#f1f5f9" stroke="#cbd5e1">
        <rect x="24" y="98" width="20" height="30" rx="6"/><rect x="50" y="98" width="20" height="30" rx="6"/>
        <rect x="76" y="98" width="20" height="30" rx="6"/><rect x="102" y="98" width="20" height="30" rx="6"/>
        <rect x="128" y="98" width="20" height="30" rx="6"/><rect x="154" y="98" width="20" height="30" rx="6"/>
      </g>
      <g font-size="14" font-weight="700" fill="#0f172a" text-anchor="middle">
        <text x="34" y="119">4</text><text x="60" y="119">8</text><text x="86" y="119">1</text>
      </g>
      <text x="24" y="150" font-size="9" fill="#b45309">Code expires in 9:41</text>
      <rect x="24" y="166" width="152" height="34" rx="8" fill="#2563eb"/>
      <text x="100" y="187" font-size="11" font-weight="600" fill="#fff" text-anchor="middle">Verify</text>
      <text x="100" y="222" font-size="10" fill="#2563eb" text-anchor="middle">Send a new code</text>
    </g>
  </g>
</svg>`;
