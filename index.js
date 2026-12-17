const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const config = require('./config');
const menu = require('./src/commands/menu');
const economy = require('./src/commands/economy');
const basic = require('./src/commands/basic');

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
  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nScan this QR code with WhatsApp > Linked devices:\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') console.log(`\n${config.botName} connected for ${config.communityName}.`);
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) startBot();
      else console.log('Logged out. Delete the auth folder and scan a new QR to connect again.');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const message of messages) {
      if (!message.message || message.key.fromMe) continue;
      const chat = message.key.remoteJid;
      const sender = message.key.participant || chat;
      const text = message.message.conversation || message.message.extendedTextMessage?.text || '';
      if (!text.startsWith(config.prefix)) continue;
      const [commandRaw, ...args] = text.slice(config.prefix.length).trim().split(/\s+/);
      const command = (commandRaw || '').toLowerCase();
      const context = { sock, chat, sender, args, command, message };
      try {
        if (command === 'menu') await menu.run(context);
        else if (['daily','work','balance','bal','profile','slots','coinflip','dice','leaderboard','pay','deposit','withdraw'].includes(command)) await economy.run(context);
        else if (['ping','help','owner'].includes(command)) await basic.run(context);
      } catch (error) {
        console.error(`Command .${command} failed:`, error);
        await sock.sendMessage(chat, { text: 'Something went wrong. Please try again.' });
      }
    }
  });
}

startBot().catch(error => console.error('Bot failed to start:', error));
