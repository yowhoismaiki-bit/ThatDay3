
const config = require('../../config');

module.exports = {
  name: 'menu',

  run: async ({ sock, chat }) => {
    return sock.sendMessage(chat, {
      text:
`╔═══『 ${config.botName} 』═══╗
║ ${config.communityName} • Humanity's Last Sanctuary
╚══════════════════════╝

💰 ECONOMY
.daily
.work
.balance
.donate <number> <amount>
.deposit
.withdraw

🎰 CASINO (Virtual Gold Only)
.slots <bet>
.coinflip <bet> <heads/tails>
.dice <bet> <1-6>

🎮 PERSONNEL
.profile
.leaderboard
.ping

Use .help for assistance.
`
    });
  }
};
