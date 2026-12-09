function createSeed() {
  return { ratings: new Map() };
}

const state = createSeed();

function reset() {
  Object.assign(state, createSeed());
}

export default { state, reset };
