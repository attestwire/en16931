import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {validate,generateCii} from '@attestwire/en16931';
assert(validate(read('fixtures/valid.xml')).valid);
assert(!validate(read('fixtures/bad-date.xml')).valid);
assert(validate(generateCii(JSON.parse(read('fixtures/facturx.json')))).valid);
console.log('Offline checks passed');
