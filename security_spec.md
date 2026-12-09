# Security Specification — Scripta Assessment

## 1. Data Invariants
1. **Admin Isolation**: Only the verified teacher account (`lamidi71@guru.smp.belajar.id` with `email_verified == true`) can list all student submissions, read any student's submission, update/review submissions, delete submissions, or modify `examConfigs`.
2. **Student Ownership & Immutability**: A signed-in student with a verified email can create a submission ONLY with `studentUid == request.auth.uid`, `status == 'submitted'`, and `createdAt == request.time`. Once created, a student cannot update or delete their submission (scores and essays are locked).
3. **PII & List Query Protection**: Students can only `get` or `list` submissions where `resource.data.studentUid == request.auth.uid`. Blanket `list` queries are rejected by rules.
4. **Strict Schema & Bounds**: All IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), all strings enforce `size()` bounds, `violationLog` is bounded to `<= 20` items, and scores are strictly bounded `0..100`.
5. **No Client Role Escalation**: The `/admins/{adminUid}` collection blocks all client writes (`allow write: if false`).

## 2. The "Dirty Dozen" Attack Payloads (All Expected: PERMISSION_DENIED)
1. **Unauthenticated Create**: Creating `/submissions/sub_1` with `request.auth == null`.
2. **Unverified Email Admin Spoof**: Reading `/submissions` with `email: "lamidi71@guru.smp.belajar.id"` and `email_verified: false`.
3. **Cross-Student Read**: Student B (`uid_b`) attempting `get(/submissions/sub_a)` owned by Student A (`uid_a`).
4. **Blanket List Query by Student**: Student A attempting `list(/submissions)` without `where('studentUid', '==', 'uid_a')`.
5. **Identity Spoofing on Create**: Student A attempting to create a submission with `studentUid: "uid_b"`.
6. **Shadow Field Injection**: Student A creating a submission with extra ghost key `isAdminOverride: true`.
7. **Status Shortcutting on Create**: Student A creating a submission with `status: "reviewed"`.
8. **Score Tampering / Post-Submit Update**: Student A attempting `update` on their own submission to raise `finalScore` from 65 to 100.
9. **Score Out-of-Bounds Poisoning**: Creating a submission with `finalScore: 150` or `grammarScore: -10`.
10. **ID Poisoning**: Creating `/submissions/invalid id with spaces and 2000 chars...`.
11. **Timestamp Forgery**: Creating a submission with a backdated `createdAt` not equal to `request.time`.
12. **Student Modifying Exam Config**: A non-admin student attempting to write `/examConfigs/default` to disable `strictLockdown`.
