import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { csvFields, ipKey, nigerianStates, stateCode } from './geoip.mjs';

describe('the IP location download', () => {
  it("reads DB-IP's Nigerian state names as state codes", () => {
    assert.equal(stateCode('Lagos'), 'LA');
    assert.equal(stateCode('Rivers State'), 'RI');
    assert.equal(stateCode('Akwa Ibom State'), 'AK');
    assert.equal(stateCode('Cross River State'), 'CR');
    assert.equal(stateCode('FCT'), 'FC');
    assert.equal(stateCode('Federal Capital Territory'), 'FC');
    assert.equal(stateCode('Niger'), 'NI');
    assert.equal(stateCode('Somewhere Else'), null);
  });

  it('splits CSV lines, quoted fields with commas included', () => {
    assert.deepEqual(csvFields('1.0.0.0,1.0.0.255,AF,NG,"Rivers State","Port Harcourt, GRA",4.8,7.0'), [
      '1.0.0.0',
      '1.0.0.255',
      'AF',
      'NG',
      'Rivers State',
      'Port Harcourt, GRA',
      '4.8',
      '7.0',
    ]);
  });

  it('keeps Nigerian ranges only, sorted, with next ranges of one state joined', async () => {
    const lines = [
      '102.89.33.0,102.89.33.255,AF,NG,Lagos,Lagos,6.5,3.4',
      '1.0.0.0,1.0.0.255,OC,AU,Queensland,"South Brisbane",-27.4,153',
      '102.89.32.0,102.89.32.255,AF,NG,Lagos,Ikeja,6.6,3.3',
      '102.90.0.0,102.90.0.255,AF,NG,FCT,Abuja,9.0,7.4',
      '102.91.0.0,102.91.0.255,AF,NG,"Unknown Place",X,0,0',
      '2c0f:f5c0::,2c0f:f5c0:ffff:ffff:ffff:ffff:ffff:ffff,AF,NG,"Rivers State","Port Harcourt",4.8,7.0',
    ];
    const states = await nigerianStates(lines);
    assert.deepEqual(states.v4, [
      [ipKey('102.89.32.0'), ipKey('102.89.33.255'), 'LA'],
      [ipKey('102.90.0.0'), ipKey('102.90.0.255'), 'FC'],
    ]);
    assert.deepEqual(states.v6, [
      ['2c0ff5c0000000000000000000000000', '2c0ff5c0ffffffffffffffffffffffff', 'RI'],
    ]);
  });
});
