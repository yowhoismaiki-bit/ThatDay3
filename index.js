
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');

const pino = require('pino');
const QRCode = require('qrcode');
const http = require('http');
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

// PRIVATE QR WEBPAGE
const QR_PAGE_SECRET = process.env.QR_PAGE_SECRET;
const PORT = process.env.PORT || 3000;

let qrImage = null;
let isStarting = false;
let reconnectTimer = null;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (
    !QR_PAGE_SECRET ||
    !/^[a-fA-F0-9]{32,}$/.test(QR_PAGE_SECRET)
  ) {
    res.writeHead(503);
    return res.end('QR page is not configured.');
  }

  const basePath = `/qr/${QR_PAGE_SECRET}`;

  if (url.pathname === '/_health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('FOUNDING TITAN is running.');
  }

  if (url.pathname === `${basePath}/data`) {
    res.writeHead(200, {
      'Content-Type': 'application/json'
    });

    return res.end(JSON.stringify({
      image: qrImage
    }));
  }

  if (url.pathname === basePath) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8'
    });

    return res.end(`<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FOUNDING TITAN — Device Link</title>
<style>
body {
  margin: 0;
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: center;
  background: #171a19;
  color: #e8dfc9;
  font-family: Arial, sans-serif;
  text-align: center;
}
main {
  width: 90%;
  max-width: 420px;
  padding: 25px;
  box-sizing: border-box;
  background: #252a27;
  border: 1px solid #746b50;
}
h1 {
  font-size: 23px;
  letter-spacing: 3px;
}
p {
  color: #bdb59f;
  line-height: 1.5;
}
img {
  width: 100%;
  max-width: 300px;
  background: white;
  padding: 10px;
  box-sizing: border-box;
}
#status {
  margin-top: 18px;
  color: #c6ad70;
}
</style>
</head>
<body>
<main>
<h1>FOUNDING TITAN</h1>
<p>HUMANITY'S LAST SANCTUARY.</p>
<p>Scan this QR code using WhatsApp on your other phone.</p>
<div id="qr">Waiting for QR code...</div>
<div id="status">Connecting...</div>
</main>

<script>
async function refreshQR() {
  try {
    const response = await fetch(
      ${JSON.stringify(basePath + '/data')},
      { cache: 'no-store' }
    );

    const data = await response.json();
    const container = document.getElementById('qr');
    const status = document.getElementById('status');

    if (data.image) {
      container.innerHTML = '';
      const img = document.createElement('img');
      img.src = data.image;
      img.alt = 'WhatsApp linking QR code';
      container.appendChild(img);
      status.textContent = 'Ready to scan';
    } else {
      container.textContent = 'Waiting for QR code...';
      status.textContent = 'Keep this page open.';
    }
  } catch (error) {
    document.getElementById('status').textContent =
      'Unable to load QR code. Refresh the page.';
  }
}

refreshQR();
setInterval(refreshQR, 2000);
</script>
</body>
</html>`);
  }

  res.writeHead(404);
  res.end('Not found.');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`FOUNDING TITAN QR webpage listening on port ${PORT}`);
});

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

    sock.ev.on('connection.update', async ({
      connection,
      lastDisconnect,
      qr
    }) => {

      if (qr && !state.creds.registered) {
        try {
          qrImage = await QRCode.toDataURL(qr, {
            errorCorrectionLevel: 'M',
            margin: 2,
            width: 420
          });

          console.log('A new WhatsApp QR code is ready on the private webpage.');
        } catch (error) {
          console.error('QR GENERATION ERROR:', error);
        }
      }

      if (connection === 'open') {
        qrImage = null;

        console.log(
          `\n${config.botName} connected for ${config.communityName}.`
        );
      }

      if (connection === 'close') {
        qrImage = null;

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
          isStarting = false;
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
