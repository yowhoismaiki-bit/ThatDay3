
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

/* ==========================================
   FOUNDING TITAN — PERSONNEL COMMAND
   ========================================== */

.command-body {
  background: #15140f;
}

.command-body .shell {
  width: min(1180px, 94vw);
}

/* TOP NAVIGATION */

.command-top {
  gap: 15px;
  min-height: 85px;
}

.top-left {
  display: flex;
  align-items: center;
  gap: 15px;
}

.menu-toggle {
  width: 43px;
  height: 43px;
  padding: 0;
  font-size: 19px;
  background: #29271f;
  color: var(--gold2);
  border: 1px solid var(--line);
}

.top-status {
  color: var(--muted);
  font: 600 10px Oswald;
  letter-spacing: 2px;
}

.status-dot,
.online-indicator span {
  display: inline-block;
  width: 7px;
  height: 7px;
  background: #78966c;
  border-radius: 50%;
  margin-right: 7px;
  box-shadow: 0 0 9px #78966c88;
}

.logout-button {
  width: auto;
  margin: 0;
}

/* MENU DRAWER */

.menu-overlay {
  position: fixed;
  inset: 0;
  z-index: 20;
  background: #000a;
  opacity: 0;
  visibility: hidden;
  transition: .25s;
}

.menu-overlay.open {
  opacity: 1;
  visibility: visible;
}

.side-menu {
  position: fixed;
  z-index: 21;
  inset: 0 auto 0 0;
  width: min(320px, 85vw);
  padding: 25px 20px;
  background: #191812;
  border-right: 1px solid var(--line);
  transform: translateX(-105%);
  transition: transform .25s ease;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.side-menu.open {
  transform: translateX(0);
}

.menu-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 25px;
  border-bottom: 1px solid var(--line);
}

.menu-heading small {
  display: block;
  margin-top: 6px;
  color: var(--muted);
  font: 9px Oswald;
  letter-spacing: 2px;
}

.menu-close {
  width: 35px;
  height: 35px;
  padding: 0;
  background: #29271f;
  color: var(--text);
  font-size: 21px;
}

.menu-section {
  margin: 28px 0 10px;
  color: #85795e;
  font: 600 10px Oswald;
  letter-spacing: 2.5px;
}

.menu-item {
  width: 100%;
  margin: 3px 0;
  padding: 13px 10px;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  color: #c9c0ae;
  font: 500 12px Inter;
  letter-spacing: .3px;
  transition: .2s;
}

.menu-item:hover,
.menu-item.active {
  background: #302c20;
  border-color: #64583a;
  color: var(--gold2);
  transform: none;
  box-shadow: none;
}

.icon-slot {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border: 1px dashed #62583f;
  color: #827453;
  font-size: 7px;
}

.menu-item small {
  margin-left: auto;
  color: var(--gold);
  font: 9px Oswald;
}

.menu-bottom {
  margin-top: auto;
  padding-top: 30px;
}

.online-indicator {
  margin-bottom: 15px;
  color: #9b927e;
  font: 9px Oswald;
  letter-spacing: 1.5px;
}

.menu-bottom button {
  width: 100%;
}

/* DASHBOARD SECTIONS */

.dashboard-section {
  padding: 30px 0;
}

.command-panel {
  margin: 20px 0;
  padding: 25px;
  background: linear-gradient(145deg, #27251edb, #191812ed);
  border: 1px solid var(--line);
  box-shadow: 0 15px 40px #0003;
}

.section-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 15px;
  margin-bottom: 22px;
}

.section-heading h2,
.command-panel h2 {
  font: 600 27px Oswald;
  margin: 7px 0;
}

.record-status {
  padding: 6px 10px;
  border: 1px solid #657552;
  color: #a4ba88;
  font: 10px Oswald;
  letter-spacing: 1px;
}

/* PROFILE COVER */

.profile-cover {
  position: relative;
  margin-bottom: 30px;
  padding-bottom: 15px;
  border: 1px solid var(--line);
  background: #201e17;
}

.cover-placeholder {
  height: 230px;
  display: grid;
  place-items: center;
  background:
    linear-gradient(120deg, #29271f, #171611);
  border-bottom: 1px solid var(--line);
  color: #81775f;
  font: 11px Oswald;
  letter-spacing: 3px;
}

.profile-avatar {
  width: 112px;
  height: 112px;
  margin: -57px 0 0 28px;
  position: relative;
  display: grid;
  place-items: center;
  background: #211f19;
  border: 3px solid var(--gold);
  color: var(--gold2);
  font: 10px Oswald;
  letter-spacing: 1px;
}

.profile-heading {
  padding: 15px 28px 15px;
}

.profile-heading h1 {
  margin: 9px 0;
  font: 600 clamp(27px, 5vw, 42px) Oswald;
}

.personnel-number {
  color: var(--muted);
  font: 10px Oswald;
  letter-spacing: 1.5px;
}

.personnel-number strong {
  color: var(--gold2);
}

/* PERSONNEL STATISTICS */

.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.stat {
  min-width: 0;
  padding: 17px;
  background: #171610;
  border: 1px solid #46402f;
}

.stat small {
  display: block;
  color: var(--muted);
  font: 10px Oswald;
  letter-spacing: 1.5px;
}

.stat strong {
  display: block;
  margin-top: 9px;
  overflow-wrap: anywhere;
  color: var(--gold2);
  font: 600 24px Oswald;
}

/* TERRITORY */

.territory-panel {
  position: relative;
  background:
    linear-gradient(110deg, #29271f, #1c1a14);
}

.territory-panel h2 {
  margin: 10px 0 3px;
  font: 600 clamp(28px, 5vw, 40px) Oswald;
}

.territory-wall {
  color: var(--gold2);
  font: 600 12px Oswald;
  letter-spacing: 2px;
}

.territory-divider {
  height: 1px;
  margin: 22px 0;
  background: var(--line);
}

.territory-panel button {
  margin-top: 12px;
  width: auto;
}

/* PERSONNEL SERVICES */

.service-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 13px;
  margin-top: 20px;
}

.service-card {
  padding: 15px;
  background: #191812;
  border: 1px solid #484231;
  min-width: 0;
}

.service-art {
  min-height: 100px;
  display: grid;
  place-items: center;
  background: #252219;
  border: 1px dashed #62583f;
  color: #827453;
  font: 9px Oswald;
  letter-spacing: 2px;
}

.service-card h3 {
  margin: 16px 0 7px;
  font: 600 18px Oswald;
  color: var(--gold2);
}

.service-card p {
  min-height: 40px;
  color: #b0a58f;
  font-size: 11px;
  line-height: 1.7;
}

.service-card span,
.coming-soon {
  color: #a68a4e;
  font: 600 9px Oswald;
  letter-spacing: 2px;
}

/* OTHER MENU SECTIONS */

.section-placeholder {
  min-height: 440px;
  padding: 35px;
}

.section-placeholder h1 {
  font: 600 clamp(35px, 7vw, 58px) Oswald;
  margin: 15px 0;
}

.section-placeholder p {
  max-width: 550px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.8;
}

.placeholder-art {
  min-height: 180px;
  margin: 25px 0;
  display: grid;
  place-items: center;
  border: 1px dashed #62583f;
  background: #201e17;
  color: #827453;
  font: 10px Oswald;
  letter-spacing: 3px;
}

@media(max-width:760px) {
  .command-top {
    flex-wrap: wrap;
  }

  .top-status {
    display: none;
  }

  .logout-button {
    padding: 10px;
    font-size: 10px;
  }

  .dashboard-section {
    padding: 20px 0;
  }

  .profile-cover {
    margin-top: 5px;
  }

  .cover-placeholder {
    height: 165px;
  }

  .profile-avatar {
    width: 90px;
    height: 90px;
    margin-top: -45px;
    margin-left: 17px;
  }

  .profile-heading {
    padding: 12px 17px;
  }

  .command-panel {
    padding: 19px;
  }

  .stats {
    grid-template-columns: repeat(2, 1fr);
    gap: 9px;
  }

  .stat {
    padding: 13px;
  }

  .stat strong {
    font-size: 21px;
  }

  .service-grid {
    grid-template-columns: 1fr;
  }

  .section-placeholder {
    min-height: 350px;
    padding: 22px;
  }
}

@media(max-width:360px) {
  .brand {
    font-size: 17px;
  }

  .stats {
    grid-template-columns: 1fr 1fr;
  }

  .stat strong {
    font-size: 18px;
  }
}

@media(prefers-reduced-motion:reduce) {
  *,
  *::before,
  *::after {
    scroll-behavior: auto!important;
    transition-duration: .01ms!important;
  }
}
