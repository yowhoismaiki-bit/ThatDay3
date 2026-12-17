
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');

const pino = require('pino');
const config = require('./config');

const menu = require('./src/commands/menu');
const economy = require('./src/commands/economy');
const basic = require('./src/commands/basic');

function normalizeNumber(jid) {
  return String(jid || '')
    .split('@')[0]
    .split(':')[0]
    .replace(/\D/g, '');
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: [config.botName, 'Chrome', '1.0.0']
  });

  sock.ev.on('creds.update', saveCreds);

  let pairingCodeRequested = false;

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr && !state.creds.registered && !pairingCodeRequested) {
      pairingCodeRequested = true;

      (async () => {
        try {
          const phoneNumber = process.env.BOT_PHONE_NUMBER?.replace(/\D/g, '');

          if (!phoneNumber) {
            throw new Error('BOT_PHONE_NUMBER is missing in Render environment variables.');
          }

          const code = await sock.requestPairingCode(phoneNumber);

          console.log('\n================================');
          console.log('FOUNDING TITAN PAIRING CODE');
          console.log('================================');
          console.log(`Your pairing code: ${code}`);
          console.log('================================');
          console.log('Enter this code in WhatsApp > Linked devices > Link with phone number.');
        } catch (error) {
          console.error('Pairing code error:', error.message);
          pairingCodeRequested = false;
        }
      })();
    }

    if (connection === 'open') {
      console.log(`\n${config.botName} connected for ${config.communityName}.`);
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;

      if (code !== DisconnectReason.loggedOut) {
        console.log('Connection closed. Reconnecting...');
        startBot();
      } else {
        console.log('Logged out. Remove the auth folder and pair again.');
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const message of messages) {
      if (!message.message || message.key.fromMe) continue;

      const chat = message.key.remoteJid;

      // In groups, participant is the actual sender.
      // In private chats, remoteJid is the sender.
      const senderJid = message.key.participant || chat;
      const sender = normalizeNumber(senderJid);

      const text =
        message.message.conversation ||
        message.message.extendedTextMessage?.text ||
        '';

      if (!text.startsWith(config.prefix)) continue;

      const [commandRaw, ...args] =
        text.slice(config.prefix.length).trim().split(/\s+/);

      const command = (commandRaw || '').toLowerCase();

      const context = {
        sock,
        chat,
        sender,
        args,
        command,
        message
      };

      try {
        if (command === 'menu') {
          await menu.run(context);
        } else if (
          [
            'daily',
            'work',
            'balance',
            'bal',
            'profile',
            'slots',
            'coinflip',
            'dice',
            'leaderboard',
            'give',
            'donate',
            'pay',
            'deposit',
            'withdraw'
          ].includes(command)
        ) {
          await economy.run(context);
        } else if (['ping', 'help', 'owner'].includes(command)) {
          await basic.run(context);
        }
      } catch (error) {
        console.error(`Command .${command} failed:`, error);

        await sock.sendMessage(chat, {
          text: 'Something went wrong. Please try again.'
        });
      }
    }
  });
}

startBot().catch(error => console.error('Bot failed to start:', error));
