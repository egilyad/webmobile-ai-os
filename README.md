# WebMobile AI

A phone-first mobile AI chat built with **plain HTML, CSS and JavaScript**.

No React, TypeScript, JSX, Vite, framework, or application backend.

## Run

Open `index.html` in a modern browser, or serve this folder with any static HTTP server. The app uses native browser JavaScript modules and the Google Gemini REST API.

## First milestone

- Mobile-first chat layout; intentionally narrow phone-sized presentation on desktop.
- Google Gemini API key setup, masked input, save and remove.
- Direct browser-to-Google Gemini requests.
- Warm light visual design, safe-area spacing and large touch targets.
- No accounts, backend, framework or build step.

## API key storage

The key is stored in this browser's localStorage. It is not sent to an application server, but localStorage is not a secure vault. Anyone with access to the same browser profile or developer tools may be able to retrieve it. Use only on a trusted personal device and remove the key when finished.

Chat history currently remains in memory and clears on reload.

## Check JavaScript syntax

```bash
node --check src/main.js
```
