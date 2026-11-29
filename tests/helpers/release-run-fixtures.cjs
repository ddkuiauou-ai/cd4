const fs = require('node:fs');
const path = require('node:path');

function releaseRunFixtures(test, directory) {
  const createdRuns = [];

  test.after(() => {
    for (const run of createdRuns) {
      if (!fs.lstatSync(run, { throwIfNoEntry: false })) continue;
      if (fs.realpathSync(run) !== run) throw new Error(`Release fixture moved: ${run}`);
      fs.rmSync(run, { recursive: true, force: true });
    }
  });

  return () => {
    fs.mkdirSync(directory, { recursive: true });
    const root = fs.realpathSync(directory);
    const run = fs.mkdtempSync(path.join(root, 'release-'));
    createdRuns.push(run);
    return run;
  };
}

module.exports = { releaseRunFixtures };
