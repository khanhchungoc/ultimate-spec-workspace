# Phase 3 Research: Check-in

## Release job

```ts
await db.query("UPDATE booking SET released_at = now() WHERE checked_in_at IS NULL AND starts_at < now() - interval '10 minutes'");
```
