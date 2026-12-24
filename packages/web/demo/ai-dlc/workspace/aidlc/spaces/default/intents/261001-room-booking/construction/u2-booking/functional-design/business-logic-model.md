# Business Logic Model: Booking

```mermaid
sequenceDiagram
  participant E as Employee
  participant S as Booking service
  participant D as Database
  E->>S: Book
  S->>D: Insert with overlap constraint
  D-->>S: Accepted or rejected
  S-->>E: Result
```

```ts
type Result = { ok: true; id: string } | { ok: false; nextFree: Date };
```
