import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeTipAmounts, evaluateTipSanity } from '../src/data/accounting.ts';
import { parseDecimalInput } from '../src/utils/format.ts';

describe('parseDecimalInput formatting edge cases', () => {
  it('parses plain integers and single-separator decimals', () => {
    assert.equal(parseDecimalInput('5'), 5);
    assert.equal(parseDecimalInput('5.50'), 5.5);
    assert.equal(parseDecimalInput('5,50'), 5.5);
    assert.equal(parseDecimalInput('2000'), 2000);
    assert.equal(parseDecimalInput('950.125'), 950.125);
    assert.equal(parseDecimalInput('0.500'), 0.5);
  });

  it('parses mixed thousands and decimal separators without truncating by 1000x', () => {
    assert.equal(parseDecimalInput('1.500,00'), 1500);
    assert.equal(parseDecimalInput('1,500.00'), 1500);
    assert.equal(parseDecimalInput('12.345,67'), 12345.67);
    assert.equal(parseDecimalInput('12,345.67'), 12345.67);
  });

  it('parses repeated thousands separators and rejects empty/invalid input', () => {
    assert.equal(parseDecimalInput('1.500.000'), 1500000);
    assert.equal(parseDecimalInput('1,500,000'), 1500000);
    assert.ok(Number.isNaN(parseDecimalInput('')));
    assert.ok(Number.isNaN(parseDecimalInput('abc')));
  });
});

describe('computeTipAmounts and evaluateTipSanity', () => {
  it('converts Bs tips to USD properly instead of recording raw Bs as USD', () => {
    const rate = 950;
    const bsTip = computeTipAmounts('1.500,00', 'BS', rate);
    assert.equal(bsTip.tipBs, 1500);
    assert.equal(bsTip.tipUsd, 1.58);

    const usdTip = computeTipAmounts('5,50', 'USD', rate);
    assert.equal(usdTip.tipUsd, 5.5);
    assert.equal(usdTip.tipBs, 5225);
  });

  it('flags unusually high tips that look like Bolívares typed in USD mode', () => {
    // Cashier typed 2000 Bs while in USD mode on a $12 bill
    const mistakenUsd = computeTipAmounts('2000', 'USD', 950);
    const sanity = evaluateTipSanity(mistakenUsd.tipUsd, 12);
    assert.equal(sanity.isUnusuallyHigh, true);
    assert.ok(sanity.reason && sanity.reason.includes('$2,000.00'));

    // Tip over 3x a $20 bill (threshold $60)
    assert.equal(evaluateTipSanity(65, 20).isUnusuallyHigh, true);

    // Normal tips pass cleanly
    assert.equal(evaluateTipSanity(2, 12).isUnusuallyHigh, false);
    assert.equal(evaluateTipSanity(20, 40).isUnusuallyHigh, false);
    assert.equal(evaluateTipSanity(0, 12).isUnusuallyHigh, false);
  });
});
