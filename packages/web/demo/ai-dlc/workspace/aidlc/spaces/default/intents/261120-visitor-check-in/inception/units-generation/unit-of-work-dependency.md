# Unit of Work Dependencies

```yaml
units:
  - name: u1-registration
    depends_on: []
    kind: service
  - name: u2-kiosk
    depends_on: [u1-registration]
    kind: ui
```
