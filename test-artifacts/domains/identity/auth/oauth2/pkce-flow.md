# OAuth2 PKCE Flow (Deep Folder Test)

This file lives 5 levels deep (`domains/identity/auth/oauth2/pkce-flow.md`) to test the folder drawer tree expansion, horizontal scroll, and Collapse/Expand All.

```mermaid
sequenceDiagram
  participant App as Public Client
  participant Auth as Auth Server
  App->>Auth: GET /authorize (code_challenge, S256)
  Auth-->>App: 302 Redirect (authorization_code)
  App->>Auth: POST /token (code, code_verifier)
  Auth-->>App: 200 OK (access_token, id_token)
```
