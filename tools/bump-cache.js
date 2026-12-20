import {readFileSync,writeFileSync} from 'node:fs';

const path = new URL('../sw.js', import.meta.url);
const source = readFileSync(path,'utf8');
const match = source.match(/const CACHE_VERSION = (\d+);/);
if (!match) throw new Error('CACHE_VERSION not found in sw.js');
const version = Number(match[1])+1;
writeFileSync(path,source.replace(/const CACHE_VERSION = \d+;/,`const CACHE_VERSION = ${version};`));
console.log(version);
