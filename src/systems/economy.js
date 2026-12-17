
const config = require('../../config');
const db = require('./database');

function money(amount) {
  return `${Number(amount).toLocaleString()} ${config.currencyName}`;
}

function checkBet(player, amount) {
  if (!Number.isSafeInteger(amount) || amount < config.casinoMinBet) {
    return `Minimum bet: ${money(config.casinoMinBet)}.`;
  }

  if (amount > config.casinoMaxBet) {
    return `Maximum bet: ${money(config.casinoMaxBet)}.`;
  }

  if (amount > player.gold) {
    return `You only have ${money(player.gold)} in your wallet.`;
  }

  return null;
}

function daily(player) {
  const now = Date.now();
  const remaining = config.dailyCooldown - (now - player.lastDaily);

  if (remaining > 0) {
    return `Your daily reward is on cooldown. Try again in ${formatTime(remaining)}.`;
  }

  player.lastDaily = now;
  player.gold += config.dailyReward;

  db.logTransaction('SYSTEM', player.id, config.dailyReward, 'Daily reward');
  db.save();

  return `You collected ${money(config.dailyReward)}!\nWallet: ${money(player.gold)}.`;
}

function work(player) {
  const now = Date.now();
  const remaining = config.workCooldown - (now - player.lastWork);

  if (remaining > 0) {
    return `You're tired. Work again in ${formatTime(remaining)}.`;
  }

  const earned = Math.floor(
    Math.random() * (config.workMax - config.workMin + 1)
  ) + config.workMin;

  player.lastWork = now;
  player.gold += earned;

  db.logTransaction('SYSTEM', player.id, earned, 'Work');
  db.save();

  return `You completed a shift and earned ${money(earned)}!\nWallet: ${money(player.gold)}.`;
}

function formatTime(ms) {
  const minutes = Math.ceil(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return hours ? `${hours}h ${rest}m` : `${rest}m`;
}

function gamble(player, amount, game, outcome, payout) {
  const error = checkBet(player, amount);
  if (error) return error;

  if (!Number.isSafeInteger(payout) || payout < 0) {
    return 'Invalid payout.';
  }

  player.gold -= amount;
  player.gold += payout;

  db.logTransaction(player.id, 'CASINO', amount, `${game} bet`);

  if (payout > 0) {
    db.logTransaction('CASINO', player.id, payout, `${game} payout`);
  }

  db.save();

  return `${outcome}\nBet: ${money(amount)}\nPayout: ${money(payout)}\nWallet: ${money(player.gold)}.`;
}

function coinflip(player, amount, choice) {
  const side = String(choice || '').toLowerCase();

  if (!['heads', 'tails'].includes(side)) {
    return 'Usage: .coinflip 100 heads (or tails)';
  }

  const result = Math.random() < 0.5 ? 'heads' : 'tails';
  const win = result === side;

  return gamble(
    player,
    amount,
    'Coinflip',
    `The coin landed on ${result}. ${win ? 'You won!' : 'You lost!'}`,
    win ? amount * 2 : 0
  );
}

function dice(player, amount, guess) {
  const number = Number(guess);

  if (!Number.isInteger(number) || number < 1 || number > 6) {
    return 'Usage: .dice 100 4 (guess a number from 1 to 6)';
  }

  const result = Math.floor(Math.random() * 6) + 1;
  const win = result === number;

  return gamble(
    player,
    amount,
    'Dice',
    `The dice rolled ${result}. ${win ? 'Exact match! You won!' : 'No match!'}`,
    win ? amount * 5 : 0
  );
}

function slots(player, amount) {
  const symbols = ['🍒', '🍋', '🔔', '⭐', '7️⃣'];

  const reels = Array.from(
    { length: 3 },
    () => symbols[Math.floor(Math.random() * symbols.length)]
  );

  const triple = reels.every(symbol => symbol === reels[0]);
  const pair = new Set(reels).size === 2;

  const payout = triple
    ? amount * (reels[0] === '7️⃣' ? 10 : 5)
    : pair ? amount : 0;

  return gamble(
    player,
    amount,
    'Slots',
    `${reels.join(' | ')}\n${triple ? 'JACKPOT!' : pair ? 'Two matching symbols!' : 'No match this time.'}`,
    payout
  );
}

// Normal player-to-player donation.
function donate(sender, receiver, amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return 'Enter a valid amount. Example: .donate 628123456789 100';
  }

  if (!sender || !receiver) {
    return 'Player account not found.';
  }

  if (String(sender.id) === String(receiver.id)) {
    return "You can't donate to yourself.";
  }

  if (amount > sender.gold) {
    return `Insufficient wallet balance. You only have ${money(sender.gold)}.`;
  }

  sender.gold -= amount;
  receiver.gold += amount;

  db.logTransaction(sender.id, receiver.id, amount, 'Player donation');
  db.save();

  return `Donation successful!\nSent ${money(amount)} to ${receiver.name}.\nRemaining wallet: ${money(sender.gold)}.`;
}

// Founder creates Gold without spending any.
function founderGive(senderId, receiver, amount) {
  const ownerNumber = String(config.ownerNumber || '').replace(/\D/g, '');
  const senderNumber = String(senderId || '').replace(/\D/g, '');

  if (!ownerNumber || senderNumber !== ownerNumber) {
    return 'Access denied. Founder command only.';
  }

  if (!receiver) {
    return 'Player account not found.';
  }

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return 'Enter a valid amount. Example: .give 628123456789 1000';
  }

  if (!Number.isSafeInteger(receiver.gold + amount)) {
    return 'That amount is too large.';
  }

  receiver.gold += amount;

  db.logTransaction('FOUNDER', receiver.id, amount, 'Founder Gold grant');
  db.save();

  return `Founder grant successful!\n${money(amount)} issued to ${receiver.name}.\nTheir wallet: ${money(receiver.gold)}.`;
}

// Kept for compatibility with the existing .pay command.
function transfer(sender, receiver, amount) {
  return donate(sender, receiver, amount);
}

module.exports = {
  money,
  daily,
  work,
  coinflip,
  dice,
  slots,
  donate,
  founderGive,
  transfer,
  formatTime
};
