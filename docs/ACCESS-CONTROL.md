# MetaMago Access Control — design proposal

Status: unified application architecture; configured activation staging implemented, document operation gates and PWA integration pending.

## Deployment
One application shell and source tree supports unrestricted default mode and optional configured activation mode on any static HTTPS host, including GitHub Pages and Apache. The configured build currently keeps the workspace inert pending operation gates. No application backend is required. GitHub Pages cannot configure Apache headers; registry freshness is bounded by hosting propagation, browser checks and signed expiry. Do not publish employee registries publicly without organisational approval. Feature flags are an administrative convenience, not a security boundary: public source and client-side code can be modified. Do not rely on activation to protect confidential data or enforce organisational access policies. Use Apache authentication or organisational SSO where actual access control is required.

## Activation flow
Generate a random 256-bit installation identifier using Web Crypto, persist only that identifier under a dedicated origin-scoped storage key in Enterprise. Request approval via user-initiated mailto; no automatic mail. Administrator verifies identity separately and imports the request into an offline administrative utility. Publish a signed registry containing SHA-256 identifiers, enabled features and expiry, never names or email addresses. Private signing key stays outside the web root and repository. Use ECDSA P-256/SHA-256 with an explicit versioned envelope and pinned public key. Registry identifiers are pseudonymous, not anonymous; restrict distribution appropriately.

## Validation
Verify signature over exact payload bytes before parsing the payload. Reject malformed, expired or unknown-version registries and unknown feature identifiers. Check on startup, before reserved actions, and periodically while online. Fetch same-origin registry with no-store; exclude it from service-worker caching. Deny reserved actions when validation fails; ordinary features remain available. Registry expiry bounds stale approvals but client clocks and replay cannot be trusted as security boundaries. Browser storage clearing or profile changes require reactivation. No hardware fingerprinting. No document bytes, passwords or metadata in storage or requests. Existing Community storage-free tests remain mandatory. Enterprise CSP must permit only the required same-origin registry fetch; do not broaden document processing network access unnecessarily.

## Implementation gates
1. Pure registry schema and signature verification, synthetic tests for invalid signature, expiry, malformed payload and feature denial.
2. Offline administrator utility: import/export, approve/revoke, key management and explicit signing; no private key committed or deployed.
3. Enterprise activation screen and user-initiated email request; isolated storage exception.
4. Host-neutral build configuration, optional Apache cache headers, service-worker exclusion and fail-closed feature gating.
5. Browser tests for activation, revocation, offline failure, storage isolation, accessibility and existing regression suite.
6. Authorised staging acceptance; no production deployment or release without approval.

Access activation is not evidence of permission to modify a particular document. Document-level authorisation and applicable credentials remain separate requirements. Excel Unlock Engine is not implemented by this design change.
