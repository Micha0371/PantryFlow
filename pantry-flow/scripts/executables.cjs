'use strict';
// External programs run from fixed absolute paths, never a PATH lookup (Sonar S4036). Resolved
// lazily, so importing a module on a machine without Docker does not throw.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DOCKER_CANDIDATES = [
  '/usr/bin/docker',
  '/usr/local/bin/docker',
  '/opt/homebrew/bin/docker',
  '/Applications/Docker.app/Contents/Resources/bin/docker',
  String.raw`C:\Program Files\Docker\Docker\resources\bin\docker.exe`,
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'DockerDesktop', 'resources', 'bin', 'docker.exe'),
];
const TASKKILL = String.raw`C:\Windows\System32\taskkill.exe`;

function dockerExecutable(candidates = DOCKER_CANDIDATES) {
  const found = candidates.find(candidate => fs.existsSync(candidate));
  if (!found) throw new Error(`No docker found at a fixed path (${candidates.join(', ')})`);
  return found;
}
function taskkillExecutable() {
  return TASKKILL;
}

module.exports = { DOCKER_CANDIDATES, dockerExecutable, taskkillExecutable };
