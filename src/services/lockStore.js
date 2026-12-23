// In-memory locks, the source of truth. Locking is not implemented yet.
const locks = new Map();

const getAll = () => Array.from(locks.values());

module.exports = { getAll };
