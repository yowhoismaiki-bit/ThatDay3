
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

let isStarting = false;
let reconnectTimer = null;

async function startBot() {
  if (isStarting) return;
  isStarting = true;

  try {
    const { state, saveCreds } =
      await useMultiFileAuthState('./auth');

    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'info' }),
      printQRInTerminal: false,
      browser: [config.botName, 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    let pairingCodeRequested = false;

    sock.ev.on('connection.update', async ({
      connection,
      lastDisconnect,
      qr
    }) => {
      if (
        qr &&
        !state.creds.registered &&
        !pairingCodeRequested
      ) {
        pairingCodeRequested = true;

        try {
          await new Promise(resolve => setTimeout(resolve, 3000));

          const phoneNumber =
            process.env.BOT_PHONE_NUMBER?.replace(/\D/g, '');

          if (!phoneNumber) {
            throw new Error(
              'BOT_PHONE_NUMBER is missing in Render environment variables.'
            );
          }

          const code = await sock.requestPairingCode(phoneNumber);

          console.log('\n================================');
          console.log('FOUNDING TITAN PAIRING CODE');
          console.log('================================');
          console.log(`Your pairing code: ${code}`);
          console.log('================================');
          console.log(
            'WhatsApp > Linked devices > Link with phone number.'
          );

        } catch (error) {
          console.error('PAIRING CODE ERROR:', error);
          pairingCodeRequested = false;
        }
      }

      if (connection === 'open') {
        console.log(
          `\n${config.botName} connected for ${config.communityName}.`
        );
      }

      if (connection === 'close') {
        const error = lastDisconnect?.error;
        const code = error?.output?.statusCode;

        console.error('\nCONNECTION CLOSED DETAILS:', {
          statusCode: code,
          reason: DisconnectReason[code] || 'Unknown',
          message: error?.message,
          stack: error?.stack
        });

        if (code === DisconnectReason.loggedOut) {
          console.error(
            'WhatsApp logged out. A fresh pairing is required.'
          );
          return;
        }

        if (reconnectTimer) clearTimeout(reconnectTimer);

        console.log('Reconnecting in 5 seconds...');

        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          isStarting = false;
          startBot().catch(console.error);
        }, 5000);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const message of messages) {
        if (!message.message || message.key.fromMe) continue;

        const chat = message.key.remoteJid;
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
          } else if (
            ['ping', 'help', 'owner'].includes(command)
          ) {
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

  } catch (error) {
    console.error('BOT START ERROR:', error);
    isStarting = false;
    throw error;
  }
}

startBot().catch(console.error);
