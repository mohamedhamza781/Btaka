# Threat Model: Story 5 (Admin Control Plane, RBAC, Audit Log & Support)

> **Threat Model Standard:** STRIDE Analysis for Privileged Operations, RBAC, Immutable Audit Trail & Notifications.

---

## 1. Scope & Protected Assets

- **Asset 1:** Admin staff accounts, RBAC role definitions, and permission matrices.
- **Asset 2:** Immutable Audit Log (`AuditLogEntry`) recording all privileged mutations.
- **Asset 3:** Financial refund/compensation approvals and operating hours/pause configuration.
- **Asset 4:** Customer complaints and Merchant/Courier-to-Admin chat transcripts.

---

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Staff member shares credentials or logs in without email/password verification. | Enforce strong password hashing (Argon2/scrypt), rate-limited login, and short-lived signed session tokens. | `ac_5_auth_hardening` |
| **Tampering** | Privileged or non-privileged user attempts to alter or delete Audit Log entries to hide fraudulent refunds. | `AuditLogRepository` exposes `append` and `query` only; database role/triggers and application layer forbid `UPDATE`/`DELETE` on audit table (`ac_5_2`). | `ac_5_2` |
| **Repudiation** | Admin staff denies reassigning a courier, changing pricing, or approving a refund. | Every privileged command wraps mutation + `AuditLogEntry` append in the same atomic transaction, capturing actor ID, action, target ID, timestamp, and before/after JSON diff. | `ac_5_2` |
| **Information Disclosure** | Support staff without financial permissions views full payment gateway metadata or refund settlements. | RBAC enforces section-level and action-level permissions (`view`, `create`, `edit`, `delete`, `approve`) on every Admin endpoint (`ac_5_1`). | `ac_5_1` |
| **Denial of Service** | Malicious user uploads executable/oversized files via customer complaint form. | Text-only complaints in MVP; file/image uploads are disabled (`ac_5_3`), with strict max character length validation. | `ac_5_3` |
| **Elevation of Privilege** | Lower-privileged staff member edits their own RBAC role to grant `refund:approve` or `rbac:manage`. | Role/permission management requires `rbac:manage` permission and prevents self-escalation; all role changes are audit-logged (`ac_5_1`, `ac_5_2`). | `ac_5_1` |
