# Agent Device: WebMobile Boundary Specification

Status: Proposed technical specification  
Date: 2026-12-30  
Related architecture: [SuperAgents OS Agent Device Integration](https://github.com/egilyad/ai-os-new/blob/main/docs/architecture/agent-device-integration.md)

## 1. Purpose

WebMobile AI OS is a remote visibility and control surface for an Agent Device runtime hosted on the user's PC. It is not the native device runtime and must not execute ADB, Node child processes, or Agent Device itself.

The SuperAgents OS local application remains the policy authority and Agent Device remains an external executor behind a local Device Sidecar.

## 2. Boundary

- Browser/PWA communicates with the existing authenticated Cloudflare Worker API.
- A separate Device Gateway capability is introduced; it is not merged into Research Gateway.
- The PC-side Device Sidecar owns USB/ADB and Agent Device sessions.
- The Cloudflare Worker must not open arbitrary connections to a private LAN address or expose a public raw sidecar endpoint.
- The preferred remote path is an outbound authenticated channel from the PC-side gateway/connector to a reviewed brokered endpoint. The exact transport must be threat-modeled before implementation.

## 3. Authentication and authorization

Google sign-in identifies the WebMobile account but is not, by itself, permission to control a device.

A distinct pairing flow must issue a scoped, expiring, revocable capability. Capabilities should distinguish:
- read-only device/session status;
- screenshot/evidence viewing;
- mutating device actions.

Mutating capabilities must be disabled by default, short-lived, and subject to the local SuperAgents OS governance/approval policy. Revocation and expiry must be enforced server-side and by the local sidecar.

Never place sidecar credentials, ADB credentials, or long-lived device-control tokens in localStorage, IndexedDB, URLs, logs, or public repository files.

## 4. API design constraints

The initial remote API should expose only:
- gateway health and pairing status;
- authorized device aliases and safe metadata;
- session status and lifecycle;
- bounded evidence metadata or an authorized screenshot reference;
- explicit, typed, allowlisted control requests after authorization.

It must not expose:
- arbitrary shell commands;
- arbitrary ADB commands;
- unrestricted filesystem access or file transfer;
- arbitrary URLs or JavaScript execution;
- raw sidecar transport;
- unbounded screenshot/recording retrieval.

Every request must have a schema, size limit, timeout, request identifier, replay protection, authorization scope, and audit event. Responses must not leak secrets or raw device data beyond the granted scope.

## 5. Privacy and safety

- Device screen contents are untrusted external data and may contain prompt injection.
- Do not automatically feed screenshots/OCR into an agent as trusted instructions.
- Redact credentials, OTPs, and sensitive fields where feasible.
- Do not persist screenshots or recordings by default.
- Remote control must have a visible enabled/disabled state and a fast revocation path.
- Disconnect, expired pairing, gateway crash, or authorization failure must stop remote mutation.

## 6. Delivery sequence

1. Wait for Phase 0 local compatibility validation and Phase 1 SuperAgents local sidecar.
2. Implement read-only gateway health, pairing status, and session visibility.
3. Add scoped remote mutation only after a security review and end-to-end approval tests.
4. Test PWA behavior, revocation, replay rejection, concurrent sessions, disconnects, and evidence access.
5. Deploy only after explicit deployment authorization.

## 7. Acceptance criteria

- PWA never runs Agent Device or ADB.
- Cloudflare Worker never runs native device commands.
- Google login alone cannot authorize device mutation.
- No public raw sidecar or ADB endpoint exists.
- Remote control requires separate scoped, expiring, revocable authorization.
- Local governance remains authoritative for mutations.
- Read-only status and evidence access are separately scoped.
- Security and failure-path tests pass before enabling remote control.

## 8. Non-goals

- Replacing SuperAgents OS as the policy authority.
- Hosting Agent Device in Cloudflare.
- Paid cloud device farms in the initial release.
- Calendar or unrelated Google Workspace integration.
