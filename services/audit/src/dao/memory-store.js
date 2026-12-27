function createSeed() {
  return { auditLogs: [] };
}

const state = createSeed();

function reset() {
  Object.assign(state, createSeed());
}

export default { state, reset };
