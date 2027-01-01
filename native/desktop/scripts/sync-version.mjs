#!/usr/bin/env node
/**
 * Syncs FinDeck's semver version into `tauri.conf.json` and `Cargo.toml`
 * without relying on shell-specific inline quoting.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(DESKTOP_DIR, '..', '..');

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const rawVer = String(process.env.FINDECK_APP_VERSION || rootPkg.version || '3.2.0').replace(/^v/i, '').trim();
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(rawVer)) {
  throw new Error(`Invalid Tauri semantic version: "${rawVer}"`);
}

const confPath = path.join(DESKTOP_DIR, 'src-tauri', 'tauri.conf.json');
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
conf.version = rawVer;
fs.writeFileSync(confPath, `${JSON.stringify(conf, null, 2)}\n`, 'utf8');

const cargoPath = path.join(DESKTOP_DIR, 'src-tauri', 'Cargo.toml');
const cargoOriginal = fs.readFileSync(cargoPath, 'utf8');
const cargoUpdated = cargoOriginal.replace(/^version\s*=\s*"[^"]+"/m, `version = "${rawVer}"`);
if (cargoUpdated === cargoOriginal && !cargoOriginal.includes(`version = "${rawVer}"`)) {
  throw new Error('Failed to locate package version line in Cargo.toml');
}
fs.writeFileSync(cargoPath, cargoUpdated, 'utf8');

console.log(`[sync-version] Synced Tauri desktop manifests to version ${rawVer}`);
