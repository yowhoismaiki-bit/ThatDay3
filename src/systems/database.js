const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '../../data/database.json');
const config = require('../../config');

const emptyData = { players: {}, transactions: [] };

function loadData() {
  try {
    if (!fs.existsSync(file)) return structuredClone(emptyData);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.error('Could not read database.json:', error.message);
    return structuredClone(emptyData);
  }
}

let data = loadData();

function saveData() {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function getPlayer(id, name = 'Survivor') {
  if (!data.players[id]) {
    data.players[id] = {
      id, name, gold: config.startingGold, bank: 0, inventory: [],
      lastDaily: 0, lastWork: 0, createdAt: Date.now()
    };
    saveData();
  } else if (name && data.players[id].name !== name) {
    data.players[id].name = name;
  }
  return data.players[id];
}

function logTransaction(from, to, amount, reason) {
  data.transactions.push({ from, to, amount, reason, at: Date.now() });
  if (data.transactions.length > 1000) data.transactions.shift();
}

function save() { saveData(); }
function allPlayers() { return Object.values(data.players); }

module.exports = { getPlayer, logTransaction, save, allPlayers };
