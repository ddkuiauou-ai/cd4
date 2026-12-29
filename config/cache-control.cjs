// The search list is shared across documents. Its stable URL must revalidate after a day.
const searchData = 'public, max-age=86400, must-revalidate';
const revalidate = 'public, max-age=0, must-revalidate';
const immutable = 'public, max-age=31536000, immutable';

function forFile(key, isImmutable = false) {
  if (key === 'search-data.json') return searchData;
  return isImmutable ? immutable : revalidate;
}

module.exports = { searchData, revalidate, immutable, forFile };
