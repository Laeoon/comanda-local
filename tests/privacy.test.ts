import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_PRIVACY_AUTO_HIDE_MINUTES,
  displayBs,
  displayUsd,
  getPrivacyAutoHideMs,
  isScopeVisible,
  parsePrivacyAutoHideMinutes,
  shouldAutoHideAmounts,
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

describe('Privacy auto-hide helpers (inactivity timeout)', () => {
  it('parses valid timeout options and falls back to default 5 minutes', () => {
    assert.equal(DEFAULT_PRIVACY_AUTO_HIDE_MINUTES, 5);
    assert.equal(parsePrivacyAutoHideMinutes(0), 0);
    assert.equal(parsePrivacyAutoHideMinutes('2'), 2);
    assert.equal(parsePrivacyAutoHideMinutes(5), 5);
    assert.equal(parsePrivacyAutoHideMinutes('10'), 10);

    assert.equal(parsePrivacyAutoHideMinutes(null), 5);
    assert.equal(parsePrivacyAutoHideMinutes(''), 5);
    assert.equal(parsePrivacyAutoHideMinutes(7), 5);
    assert.equal(parsePrivacyAutoHideMinutes('invalid'), 5);
    assert.equal(parsePrivacyAutoHideMinutes(-5), 5);
  });

  it('converts minutes to ms and disables auto-hide when set to 0', () => {
    assert.equal(getPrivacyAutoHideMs(0), null);
    assert.equal(getPrivacyAutoHideMs(2), 120_000);
    assert.equal(getPrivacyAutoHideMs(5), 300_000);
    assert.equal(getPrivacyAutoHideMs(10), 600_000);
  });

  it('triggers auto-hide only when visible and elapsed inactivity reaches timeout', () => {
    const start = 1_000_000;
    const timeoutMs = 300_000;

    assert.equal(shouldAutoHideAmounts('hidden', start, start + timeoutMs + 1, timeoutMs), false);
    assert.equal(shouldAutoHideAmounts('full', start, start + timeoutMs + 1, null), false);
    assert.equal(shouldAutoHideAmounts('partial', start, start + timeoutMs - 1, timeoutMs), false);
    assert.equal(shouldAutoHideAmounts('partial', start, start + timeoutMs, timeoutMs), true);
    assert.equal(shouldAutoHideAmounts('full', start, start + timeoutMs + 5000, timeoutMs), true);
  });
});
