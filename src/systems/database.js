
const fs = require('fs');
const path = require('path');
const config = require('../../config');

const file = path.join(__dirname, '../../data/database.json');

const emptyData = {
  players: {},
  transactions: []
};

function loadData() {
  try {
    if (!fs.existsSync(file)) {
      return structuredClone(emptyData);
    }

    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));

    return {
      players: parsed.players || {},
      transactions: Array.isArray(parsed.transactions)
        ? parsed.transactions
        : []
    };
  } catch (error) {
    console.error('Database loading failed:', error.message);
    throw error;
  }
}

let data = loadData();

function saveData() {
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const temporaryFile = `${file}.tmp`;

  fs.writeFileSync(
    temporaryFile,
    JSON.stringify(data, null, 2),
    'utf8'
  );

  fs.renameSync(temporaryFile, file);
}

// Find a player without creating one.
function findPlayer(id) {
  return data.players[String(id)] || null;
}

// Get a player, creating their record if they are new.
function getPlayer(id, name = 'Survivor') {
  id = String(id);

  if (!data.players[id]) {
    data.players[id] = {
      id,
      name: name || 'Survivor',
      gold: config.startingGold,
      bank: 0,
      inventory: [],
      lastDaily: 0,
      lastWork: 0,
      createdAt: Date.now()
    };

    saveData();
  } else {
    const player = data.players[id];

    // Keep older player records compatible.
    if (!Array.isArray(player.inventory)) player.inventory = [];
    if (!Number.isFinite(player.gold)) player.gold = config.startingGold;
    if (!Number.isFinite(player.bank)) player.bank = 0;
    if (!Number.isFinite(player.lastDaily)) player.lastDaily = 0;
    if (!Number.isFinite(player.lastWork)) player.lastWork = 0;

    if (name && player.name !== name) {
      player.name = name;
      saveData();
    }
  }

  return data.players[id];
}

// Record an economy or game transaction.
function logTransaction(from, to, amount, reason) {
  data.transactions.push({
    from: String(from),
    to: String(to),
    amount: Number(amount),
    reason: String(reason || 'Transaction'),
    at: Date.now()
  });

  // Keep the latest 2,000 records.
  if (data.transactions.length > 2000) {
    data.transactions = data.transactions.slice(-2000);
  }
}

// Retrieve transactions involving a player.
function getTransactions(playerId, limit = 10) {
  const id = String(playerId);
  const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 50));

  return data.transactions
    .filter(tx => tx.from === id || tx.to === id)
    .slice(-safeLimit)
    .reverse();
}

function save() {
  saveData();
}

function allPlayers() {
  return Object.values(data.players);
}

module.exports = {
  getPlayer,
  findPlayer,
  logTransaction,
  getTransactions,
  save,
  allPlayers
};
