// Example: reply with the same short text to every message, without using the AI.
// Copy this file to my-settings.js to use it. my-settings.js stays on your computer (it's in .gitignore).
module.exports = {
    FIXED_REPLY: '63',          // sent to every message, including photos, voice notes and stickers
    REPLY_TO_EVERYONE: false,   // false = only people and groups in allowed-contacts.txt; true = every chat
    GROUP_REPLY_MODE: 'all',    // in listed groups, reply to every message ('mention' = only when you're @mentioned)
    REPLY_PREFIX: '',           // nothing added in front of the reply
    PAUSE_MINUTES_AFTER_YOU_REPLY: 0,
};
