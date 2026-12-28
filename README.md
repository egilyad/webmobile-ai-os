# WebMobile AI

A phone-first AI chat application built as a separate project from SuperAgents OS.

## First milestone

- Mobile-first chat interface with a deliberately narrow phone layout on desktop.
- Google Gemini integration through the official `@google/genai` browser SDK.
- User-provided API key, masked in settings and removable at any time.
- Direct browser-to-Gemini requests; this app does not include an application backend.
- Warm light theme, large touch targets, safe-area spacing, and a keyboard-friendly composer.

## Run locally

```bash
npm install
npm run dev
```

Create a Gemini API key in Google AI Studio, open Settings in the app, and paste it there. Never commit an API key to this repository.

## Build

```bash
npm run build
npm run preview
```

## Key storage and privacy

The key is stored in this browser's localStorage so it remains available after reloads. It is not sent to an application server, but browser storage is not a secure vault: anyone with access to the same browser profile or its developer tools may be able to retrieve it. Use this only on a trusted personal device, and remove the key when finished.

Chat history currently lives in memory and is cleared when the page is reloaded. No account or app database is required for this first milestone.

## Current scope

This is the first working foundation, not the finished product. PWA installation, offline behavior, conversation persistence, model selection, and richer chat controls can be added in later milestones.
