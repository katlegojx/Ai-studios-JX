# Security Spec — The Merchant (SEDIBA SPAR EXPRESS)

## 1. Data Invariants
1. Default-deny catch-all at `/databases/{database}/documents/{document=**}`.
2. Every read/write requires `request.auth != null` and `request.auth.token.email_verified == true`.
3. Every store subcollection enforces parent membership via `stores/{storeId}/profiles/{request.auth.uid}` (or bootstrapped owner email `katlegojosh@gmail.com` verified).
4. Public sign-up is strictly blocked: creating a profile requires either being the bootstrapped owner OR atomically redeeming a matching unused `/invite_codes/{code}` document (`used_at == request.time`, matching `email`, matching `role`).
5. PII isolation: `staff` users can `get` only their own profile doc and cannot `list` other team profiles. `owner` and `manager` can view team profiles. Only `owner` can invite members, change roles, or remove members.
6. Audit records (`product_events`, `waste_events`) are append-only (no client update or delete).
7. All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars). Every string and array enforces `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads (must return PERMISSION_DENIED)
1. **Unauthenticated read**: `get /stores/sediba-spar-express/products/p1` with `auth: null`.
2. **Email spoofing**: `get /stores/sediba-spar-express` with `email: "katlegojosh@gmail.com"`, `email_verified: false`.
3. **Self-assigned owner escalation**: `create /stores/sediba-spar-express/profiles/u2` with `{ role: "owner" }` by non-owner without invite.
4. **Public sign-up without invite**: `create /stores/sediba-spar-express/profiles/u3` with `{ role: "staff" }` and no `/invite_codes` batch write.
5. **Reusing consumed invite code**: `update /invite_codes/SPAR-1234` where existing `used_at != null`.
6. **Staff listing all team PII**: `list /stores/sediba-spar-express/profiles` by user with `role: "staff"`.
7. **Staff escalating own role**: `update /stores/sediba-spar-express/profiles/u3` modifying `role: "manager"`.
8. **Shadow ghost field injection**: `create /stores/sediba-spar-express/products/p99` including `{ isAdmin: true }`.
9. **Value poisoning**: `update /stores/sediba-spar-express/products/p1` setting `{ quantity: "lots" }` or 200KB `name`.
10. **ID poisoning**: `create /stores/sediba-spar-express/products/${"a".repeat(200)}`.
11. **Tampering waste audit log**: `delete /stores/sediba-spar-express/waste_events/w1` by staff or manager.
12. **Manager deleting team member**: `delete /stores/sediba-spar-express/profiles/u3` by user with `role: "manager"`.
