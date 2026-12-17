const config = require('../../config');
module.exports = {
  name: 'menu',
  run: async ({ sock, chat }) => sock.sendMessage(chat, { text:
`╔═══『 ${config.botName} 』═══╗
║ ${config.communityName} • Humanity's Last Sanctuary
╚══════════════════════╝

💰 ECONOMY
.daily
.work
.balance
.pay
.deposit
.withdraw

🎰 CASINO (virtual Gold only)
.slots <bet>
.coinflip <bet> <heads/tails>
.dice <bet> <1-6>

🎮 FUN
.ping
.profile
.leaderboard

Use .help <command> for help.
` })
};
