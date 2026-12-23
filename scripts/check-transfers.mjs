// Verify the archived replay data without a browser, network, or saved review.
import assert from 'node:assert/strict'
import {loadWorld} from '../dispatch.js'
import {history,radioStatus} from '../public/ztl/flight-history.js'

const world=loadWorld()
const {byFlight,coordination}=history(world)
const f=world.flights.find(f=>f.call==='ATN3408')
const rows=byFlight.get(f.id)
assert.equal(rows.length,20)
assert.equal(rows.filter(r=>r.phase==='guidance').length,3)
assert.ok(rows.some(r=>r[4].includes('proceed via KAILL')))
assert.equal(rows.filter(r=>r.speaker==='Pilot').length,5)
assert.equal(rows.filter(r=>r.speaker==='ATC').length,5)
assert.deepEqual(rows.filter(r=>r.phase==='transferred').map(r=>r[3]),['ZTL NW','ZTL NE'])
const internal=coordination.filter(r=>r[1]===f.id)
assert.equal(internal.length,7)
assert.ok(internal.every(r=>rows.includes(r)))
const radio=t=>rows.filter(r=>r.transfer&&r.speaker&&r[0]<=t)
assert.equal(radio(39233).length,0)
assert.equal(radio(40390).length,2)
assert.equal(radio(86400).length,8)
assert.match(radioStatus(f,40400,world.airports),/Control ZTL SW · Radio ZTL NW/)
assert.match(radioStatus(f,40390,world.airports),/Control ZTL SW · Radio ZTL SW/)
console.log('ATN3408 passed with 20 combined entries and two complete handoffs.')
