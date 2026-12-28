# WebMobile AI

A phone-first mobile AI chat built with **plain HTML, CSS and JavaScript**.

No React, TypeScript, JSX, Vite, framework, or application backend.

## Run

Open the published HTTPS page in a modern browser. The app uses native browser JavaScript modules, the Google Gemini REST API, and SQLite compiled to WebAssembly.

## First milestone

- Mobile-first chat layout; intentionally narrow phone-sized presentation on desktop.
- Google Gemini API key setup, masked input, save and remove.
- Direct browser-to-Google Gemini requests.
- SQLite database file stored in the browser's Origin Private File System (OPFS).
- API key, conversations and messages are stored in SQLite; chat history survives page reloads.
- No localStorage, accounts, backend, framework or build step.

## SQLite storage

The app uses sql.js (SQLite compiled to WebAssembly) and stores the SQLite database file as `webmobile-ai.sqlite` in the browser's Origin Private File System (OPFS). OPFS is private to this website's browser origin and profile; it is not automatically a visible file in Downloads and is not automatically synchronized to another device.

The database is not encrypted. The API key is not sent to an application server, but it is accessible to the browser running this app and to someone with access to the same browser profile or developer tools. Use the app only on a trusted personal device.

A later export/import feature can create a portable `.sqlite` file for backup or transfer.

## Check JavaScript syntax

```bash
node --check src/main.js
node --check src/database.js
```
