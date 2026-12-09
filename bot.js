// WhatsApp auto-reply using the offline AI (Ollama) on this computer.
// Only replies to people and groups listed in allowed-contacts.txt.
const fs = require('fs');
const path = require('path');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

// ---------- Default settings ----------
// Don't edit these: put your own values in my-settings.js (copy my-settings.example.js).
// That file stays on your computer and is never uploaded.
const DEFAULTS = {
    MODEL: 'llama3.2:3b',
    YOUR_NAME: 'the owner of this phone',
    REPLY_PREFIX: '[Auto-reply] ',     // shown at the start of every AI reply ('' to turn off)
    PAUSE_MINUTES_AFTER_YOU_REPLY: 30, // if you reply yourself in a chat, the bot stays quiet there this long
    MEMORY_MESSAGES: 20,               // how many recent messages per chat the AI remembers
    // Groups (add them to allowed-contacts.txt as:  group: Exact Group Name)
    //   'mention' = only reply when someone @mentions you or replies to one of your messages
    //   'all'     = reply to every message in the group (can be very spammy)
    GROUP_REPLY_MODE: 'mention',
    REPLY_TO_EVERYONE: false,          // true = ignore allowed-contacts.txt and reply in every chat and group
    FIXED_REPLY: '',                   // e.g. '63' = always send exactly this (no AI), to every message incl. photos/voice/stickers
    SYSTEM_PROMPT: null,               // null = use the default prompt below
};
let mine = {};
try { mine = require('./my-settings.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
const S = { ...DEFAULTS, ...mine };
const { MODEL, YOUR_NAME, REPLY_PREFIX, PAUSE_MINUTES_AFTER_YOU_REPLY, MEMORY_MESSAGES, GROUP_REPLY_MODE, REPLY_TO_EVERYONE, FIXED_REPLY } = S;
const SYSTEM_PROMPT = S.SYSTEM_PROMPT ||
    `You are an auto-reply assistant answering WhatsApp messages on behalf of ${YOUR_NAME}, who is busy right now. ` +
    `Reply briefly and casually, like a text message (1-3 sentences). ` +
    `Do not make promises, plans or commitments for ${YOUR_NAME}, and do not invent facts about them. ` +
    `If something needs ${YOUR_NAME} personally, say they will get back to them soon.`;
// ---------------------------------------

const HERE = __dirname;
const ALLOWED_FILE = path.join(HERE, 'allowed-contacts.txt');
const OLLAMA = 'http://127.0.0.1:11434/api/chat';
const CHROME = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => fs.existsSync(p));

const memory = new Map();      // chatId -> [{role, content}]
const pausedUntil = new Map(); // chatId -> timestamp
const botSentIds = new Set();  // ids of messages the bot sent, so they don't count as "you replied"
let queue = Promise.resolve(); // handle one message at a time (the AI uses the whole CPU)

const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

function loadAllowed() {
    // Re-read every time so edits apply without restarting.
    const lines = fs.existsSync(ALLOWED_FILE) ? fs.readFileSync(ALLOWED_FILE, 'utf8').split(/\r?\n/) : [];
    const numbers = new Set(), names = new Set(), groups = new Set();
    for (let line of lines) {
        line = line.trim();
        if (!line || line.startsWith('#')) continue;
        const g = line.match(/^group\s*:\s*(.+)$/i);
        if (g) { groups.add(g[1].trim().toLowerCase()); continue; }
        const digits = line.replace(/[\s+\-()]/g, '');
        if (/^\d{6,}$/.test(digits)) numbers.add(digits);
        else names.add(line.toLowerCase());
    }
    return { numbers, names, groups };
}

async function whoSent(msg) {
    const senderId = msg.author || msg.from; // in groups, msg.from is the group and msg.author is the person
    const contact = await msg.getContact().catch(() => null);
    let number = contact?.number || '';
    if (!number) {
        // Newer WhatsApp hides numbers behind "lid" ids; ask WhatsApp for the real number.
        const [info] = await client.getContactLidAndPhone([senderId]).catch(() => [{}]);
        number = (info?.pn || '').split('@')[0];
    }
    const name = contact?.name || contact?.pushname || number || 'Someone';
    return { number, name, savedName: contact?.name || '' };
}

// My own ids (phone-number id and "lid" id), used to spot @mentions of me in groups.
const myIds = new Set();
const userPart = id => String(typeof id === 'string' ? id : id?._serialized || '').split('@')[0].split(':')[0];

async function isForMe(msg) {
    if (msg.mentionedIds.some(id => myIds.has(userPart(id)))) return true;
    if (msg.hasQuotedMsg) {
        const quoted = await msg.getQuotedMessage().catch(() => null);
        if (quoted?.fromMe) return true;
    }
    return false;
}

async function askAI(chatId, text) {
    const history = memory.get(chatId) || [];
    history.push({ role: 'user', content: text });
    const res = await fetch(OLLAMA, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: MODEL,
            stream: false,
            messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history.slice(-MEMORY_MESSAGES)],
        }),
    });
    if (!res.ok) throw new Error(`AI error ${res.status}: ${await res.text()}`);
    const reply = (await res.json()).message.content.trim();
    history.push({ role: 'assistant', content: reply });
    memory.set(chatId, history.slice(-MEMORY_MESSAGES));
    return reply;
}

async function handle(msg) {
    if (msg.fromMe || msg.isStatus || msg.from === 'status@broadcast') return;
    const MEDIA = ['image', 'video', 'audio', 'ptt', 'sticker', 'document', 'location', 'vcard', 'multi_vcard', 'poll_creation'];
    if (FIXED_REPLY) {
        if (msg.type !== 'chat' && !MEDIA.includes(msg.type)) return; // skip system notices
    } else if (msg.type !== 'chat' || !msg.body.trim()) return; // AI mode: text only

    const isGroup = msg.from.endsWith('@g.us');
    const { number, name, savedName } = await whoSent(msg);
    const allowed = loadAllowed();
    const chat = await msg.getChat();
    let where = name;

    if (isGroup) {
        where = `${name} in "${chat.name}"`;
        if (!REPLY_TO_EVERYONE && !allowed.groups.has((chat.name || '').trim().toLowerCase())) {
            log(`Ignored group (not on list): "${chat.name}"`);
            return;
        }
        if (GROUP_REPLY_MODE !== 'all' && !(await isForMe(msg))) return; // not talking to me
    } else {
        const ok = REPLY_TO_EVERYONE || (number && allowed.numbers.has(number)) || (savedName && allowed.names.has(savedName.toLowerCase()));
        if (!ok) {
            log(`Ignored (not on list): ${name} ${number ? '(' + number + ')' : ''}`);
            return;
        }
    }
    const until = pausedUntil.get(msg.from) || 0;
    if (Date.now() < until) {
        log(`Paused for ${where} (you replied recently)`);
        return;
    }

    // Remove "@12345678" mention tags, and in groups tell the AI who is speaking.
    const text = msg.body.replace(/@\d{5,}/g, '').trim() || msg.body;
    log(`${where}: ${msg.type === 'chat' ? msg.body : '[' + msg.type + ']'}`);
    if (!FIXED_REPLY) await chat.sendStateTyping().catch(() => {});
    try {
        const reply = FIXED_REPLY || await askAI(msg.from, isGroup ? `${name} says: ${text}` : text);
        const sent = isGroup
            ? await msg.reply(REPLY_PREFIX + reply) // quote their message so it's clear who the reply is for
            : await chat.sendMessage(REPLY_PREFIX + reply);
        if (sent?.id?._serialized) botSentIds.add(sent.id._serialized);
        log(`  -> replied: ${reply}`);
    } catch (e) {
        log(`  !! could not reply: ${e.message}  (is Ollama running?)`);
    } finally {
        await chat.clearState().catch(() => {});
    }
}

const client = new Client({
    authStrategy: new LocalAuth({ dataPath: path.join(HERE, '.session') }),
    puppeteer: { headless: true, executablePath: CHROME },
});

client.on('qr', qr => {
    console.log('\nScan this QR code with WhatsApp on your phone:');
    console.log('  WhatsApp > Settings > Linked devices > Link a device\n');
    qrcode.generate(qr, { small: true });
});
client.on('authenticated', () => log('Logged in.'));
client.on('auth_failure', m => log('Login failed:', m));
client.on('ready', async () => {
    const me = client.info?.wid?._serialized;
    if (me) {
        myIds.add(userPart(me));
        const [info] = await client.getContactLidAndPhone([me]).catch(() => [{}]);
        if (info?.lid) myIds.add(userPart(info.lid));
    }
    const { numbers, names, groups } = loadAllowed();
    log(`Auto-reply is ON. Allowed: ${numbers.size + names.size} contact(s), ${groups.size} group(s). Close this window to stop.`);
    if (REPLY_TO_EVERYONE) log('REPLY_TO_EVERYONE is on: replying to ALL chats and groups (allowed-contacts.txt is ignored).');
    if (groups.size || REPLY_TO_EVERYONE) log(`In groups it replies ${GROUP_REPLY_MODE === 'all' ? 'to every message' : 'only when you are @mentioned or replied to'}.`);
    if (numbers.size + names.size + groups.size === 0) log('allowed-contacts.txt is empty, so nobody will get replies yet.');
});
client.on('disconnected', async r => {
    log(`Disconnected from WhatsApp (${r}).`);
    if (r === 'LOGOUT') {
        // Clear the old login so the next start shows a fresh QR code.
        await client.destroy().catch(() => {});
        fs.rmSync(path.join(HERE, '.session'), { recursive: true, force: true });
    }
    log('Close this window and double-click "Start Auto-Reply.bat" to log in again.');
    process.exit(0);
});

client.on('message', msg => { queue = queue.then(() => handle(msg)).catch(e => log('Error:', e.message)); });

// If YOU send a message in a chat yourself, pause the bot in that chat.
client.on('message_create', msg => {
    if (!msg.fromMe || botSentIds.has(msg.id._serialized)) return;
    if (REPLY_PREFIX && msg.body.startsWith(REPLY_PREFIX)) return;
    pausedUntil.set(msg.to, Date.now() + PAUSE_MINUTES_AFTER_YOU_REPLY * 60000);
});

log('Starting WhatsApp (first start can take a minute)...');
client.initialize();
