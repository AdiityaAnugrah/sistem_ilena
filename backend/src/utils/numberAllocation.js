function lowestUnusedSequence(usedNumbers) {
  const used = new Set((usedNumbers || []).map(Number).filter(number => Number.isSafeInteger(number) && number > 0));
  let candidate = 1;
  while (used.has(candidate)) candidate++;
  return Math.max(candidate, 1);
}

function collectSJSequences(documentNumbers, prefix, year) {
  const used = [];
  for (const value of documentNumbers || []) {
    const number = String(value || '');
    if (!number.startsWith(prefix)) continue;
    const match = number.slice(prefix.length).match(/^(\d+)\/SJ\/\d{2}\/(\d{4})$/);
    if (match && Number(match[2]) === Number(year)) used.push(Number(match[1]));
  }
  return used;
}

module.exports = { lowestUnusedSequence, collectSJSequences };
