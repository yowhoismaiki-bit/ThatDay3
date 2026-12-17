module.exports = {
  name: 'basic',
  run: async ({ sock, chat, command }) => {
    if (command === 'ping') return sock.sendMessage(chat, { text: '🏓 Pong! FOUNDING TITAN is online.' });
    if (command === 'owner') return sock.sendMessage(chat, { text: `Founder: ${config.ownerNumber}` });
    if (command === 'help') return sock.sendMessage(chat, { text: 'Try .menu\nEconomy: .daily, .work, .balance, .pay\nCasino: .slots 100, .coinflip 100 heads, .dice 100 4' });
  }
};
