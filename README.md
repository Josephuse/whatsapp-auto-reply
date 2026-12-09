# WhatsApp Auto-Reply (offline AI)

Auto-replies to chosen WhatsApp contacts and groups using an AI model that runs on your own computer through [Ollama](https://ollama.com). WhatsApp still needs internet; the AI does not.

> Uses an unofficial WhatsApp Web library (whatsapp-web.js). This is against WhatsApp's terms and the number can be banned.

## Setup

1. Install [Node.js](https://nodejs.org) and [Ollama](https://ollama.com), then download the model:
   ```
   ollama pull llama3.2:3b
   ```
2. In this folder, install the packages:
   ```
   npm install
   ```
3. Copy `allowed-contacts.example.txt` to `allowed-contacts.txt` and add the people and groups the bot may reply to.
4. Copy `my-settings.example.js` to `my-settings.js` and set your name, reply style and group mode. This file is in `.gitignore`, so your personal settings are never uploaded.
5. Double-click `Start Auto-Reply.bat` and scan the QR code with WhatsApp → Settings → Linked devices.

Google Chrome or Microsoft Edge must be installed.

## How it behaves

- Replies only to people and groups listed in `allowed-contacts.txt` (re-read on every message).
- Groups: `GROUP_REPLY_MODE = 'mention'` replies only when you're @mentioned or replied to; `'all'` replies to every message.
- Text messages only. Remembers the last `MEMORY_MESSAGES` messages per chat.
- `REPLY_TO_EVERYONE: true` ignores the list and replies in every chat and group.
- `FIXED_REPLY: '63'` skips the AI and sends that exact text to every message (photos, voice notes and stickers too). See `my-settings.fixed-reply.example.js`.
