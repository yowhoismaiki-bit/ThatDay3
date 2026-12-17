
const db = require('../systems/database');
const eco = require('../systems/economy');

function cleanNumber(value) {
  return String(value || '')
    .replace(/@s\.whatsapp\.net/g, '')
    .replace(/:\d+/g, '')
    .replace(/\D/g, '');
}

module.exports = {
  name: 'economy',

  run: async ({ sock, chat, sender, args, command, message }) => {
    const player = db.getPlayer(sender, message.pushName || 'Survivor');

    if (command === 'daily') {
      return sock.sendMessage(chat, { text: eco.daily(player) });
    }

    if (command === 'work') {
      return sock.sendMessage(chat, { text: eco.work(player) });
    }

    if (command === 'balance' || command === 'bal') {
      return sock.sendMessage(chat, {
        text: `💰 ${player.name}\nWallet: ${eco.money(player.gold)}\nBank: ${eco.money(player.bank)}`
      });
    }

    if (command === 'profile') {
      return sock.sendMessage(chat, {
        text: `📁 PERSONNEL FILE\nName: ${player.name}\nWallet: ${eco.money(player.gold)}\nBank: ${eco.money(player.bank)}\nInventory: ${player.inventory.length} items`
      });
    }

    if (command === 'slots' || command === 'coinflip' || command === 'dice') {
      const amount = Number(args[0]);
      let result;

      if (command === 'slots') result = eco.slots(player, amount);
      if (command === 'coinflip') result = eco.coinflip(player, amount, args[1]);
      if (command === 'dice') result = eco.dice(player, amount, args[1]);

      return sock.sendMessage(chat, { text: result });
    }

    if (command === 'leaderboard') {
      const top = db.allPlayers()
        .sort((a, b) => (b.gold + b.bank) - (a.gold + a.bank))
        .slice(0, 10);

      const lines = top.map(
        (p, i) => `${i + 1}. ${p.name} — ${eco.money(p.gold + p.bank)}`
      );

      return sock.sendMessage(chat, {
        text: `🏆 PARADIS WEALTH RANKING\n\n${lines.join('\n') || 'No players yet.'}`
      });
    }

    // Founder-only Gold creation.
    if (command === 'give') {
      const targetNumber = cleanNumber(args[0]);
      const amount = Number(args[1]);

      if (!targetNumber || !args[1]) {
        return sock.sendMessage(chat, {
          text: 'Usage: .give <phone number> <amount>\nExample: .give 628123456789 1000'
        });
      }

      const receiver = db.findPlayer(targetNumber);

      const result = eco.founderGive(sender, receiver, amount);

      return sock.sendMessage(chat, { text: result });
    }

    // Player-to-player Gold donation.
    if (command === 'donate' || command === 'pay') {
      const mentioned = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
      const quoted = message.message?.extendedTextMessage?.contextInfo?.participant;

      const targetNumber = cleanNumber(args[0]);
      const amount = Number(args[1]);

      let target;

      if (mentioned[0]) {
        target = cleanNumber(mentioned[0]);
      } else if (quoted && !args[0]) {
        target = cleanNumber(quoted);
      } else {
        target = targetNumber;
      }

      if (!target || !args.length) {
        return sock.sendMessage(chat, {
          text: 'Usage: .donate <phone number> <amount>\nExample: .donate 628123456789 100'
        });
      }

      const receiver = db.findPlayer(target);

      if (!receiver) {
        return sock.sendMessage(chat, {
          text: 'That player is not registered in FOUNDING TITAN.'
        });
      }

      const result = eco.donate(player, receiver, amount);

      return sock.sendMessage(chat, { text: result });
    }

    if (command === 'deposit') {
      const amount = Number(args[0]);

      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > player.gold) {
        return sock.sendMessage(chat, {
          text: 'Enter a valid amount within your wallet balance.'
        });
      }

      player.gold -= amount;
      player.bank += amount;

      db.logTransaction(player.id, 'BANK', amount, 'Deposit');
      db.save();

      return sock.sendMessage(chat, {
        text: `Deposited ${eco.money(amount)}. Bank: ${eco.money(player.bank)}.`
      });
    }

    if (command === 'withdraw') {
      const amount = Number(args[0]);

      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > player.bank) {
        return sock.sendMessage(chat, {
          text: 'Enter a valid amount within your bank balance.'
        });
      }

      player.bank -= amount;
      player.gold += amount;

      db.logTransaction('BANK', player.id, amount, 'Withdrawal');
      db.save();

      return sock.sendMessage(chat, {
        text: `Withdrew ${eco.money(amount)}. Wallet: ${eco.money(player.gold)}.`
      });
    }
  }
};
