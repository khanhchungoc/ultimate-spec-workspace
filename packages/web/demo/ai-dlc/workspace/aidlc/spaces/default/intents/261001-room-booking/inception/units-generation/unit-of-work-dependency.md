# Unit of Work Dependencies

```yaml
units:
  - name: u1-search
    depends_on: []
    kind: service
  - name: u2-booking
    depends_on: [u1-search]
    kind: service
  - name: u3-check-in
    depends_on: [u2-booking]
    kind: service
```
