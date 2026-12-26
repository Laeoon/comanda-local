import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  displayBs,
  displayUsd,
  isScopeVisible,
  type AmountScope,
} from '../src/utils/privacy.ts';

const ALL_SCOPES: AmountScope[] = [
  'aggregate_revenue',
  'channel_breakdown',
  'operational_cash_fund',
  'operational_debt',
  'operational_tips',
  'juridico_pending',
  'juridico_checked',
  'ticket_detail',
];

describe('Amount visibility privacy modes (hidden / partial / full)', () => {
  it('hides every scope in hidden (**) mode', () => {
    for (const scope of ALL_SCOPES) {
      assert.equal(isScopeVisible('hidden', scope), false, `expected ${scope} hidden`);
    }
    assert.equal(displayUsd(123.45, false), '$**');
    assert.equal(displayBs(6500.5, false), '** Bs');
  });

  it('shows operational scopes and masks business revenue totals in partial mode', () => {
    assert.equal(isScopeVisible('partial', 'operational_cash_fund'), true);
    assert.equal(isScopeVisible('partial', 'operational_debt'), true);
    assert.equal(isScopeVisible('partial', 'operational_tips'), true);
    assert.equal(isScopeVisible('partial', 'juridico_pending'), true);
    assert.equal(isScopeVisible('partial', 'ticket_detail'), true);

    assert.equal(isScopeVisible('partial', 'aggregate_revenue'), false);
    assert.equal(isScopeVisible('partial', 'channel_breakdown'), false);
    assert.equal(isScopeVisible('partial', 'juridico_checked'), false);
  });

  it('shows every scope and formats exact amounts in full mode', () => {
    for (const scope of ALL_SCOPES) {
      assert.equal(isScopeVisible('full', scope), true, `expected ${scope} visible`);
    }
    assert.equal(displayUsd(123.45, true), '$123.45');
    assert.equal(displayBs(6500.5, true), '6,500.50 Bs');
  });
});
