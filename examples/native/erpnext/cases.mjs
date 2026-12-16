import {readFileSync} from 'node:fs';
const seed = JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url)));

export const cases = {
  'basic': () => {},
  'mixed': (s,c) => {
    c.taxAccounts = { [c.taxAccount]: [19,7] };
    s.items[1].item_tax_template = 'Reduced VAT';
    s.items[1].item_tax_rate = JSON.stringify({[c.taxAccount]:7});
    s.taxes[0].tax_amount = s.total_taxes_and_charges = 20.4;
    s.outstanding_amount = s.grand_total = 140.4;
  },
  'advance': s => {
    s.party_account_currency = 'EUR';
    s.advances = [{allocated_amount:15},{allocated_amount:5}];
    s.total_advance = 20;
    s.outstanding_amount = 122.8;
  },
  'credit': s => {
    s.is_return = 1;
    s.return_against = s.name;
    s.name = 'SINV-RET-2026-002';
    s.posting_date = '2026-12-16';
    s.due_date = null;
    s.update_outstanding_for_self = 0;
    for (const item of s.items) {
      item.qty *= -1;
      item.net_amount *= -1;
    }
    s.net_total *= -1;
    s.total_taxes_and_charges *= -1;
    s.taxes[0].tax_amount *= -1;
    s.grand_total *= -1;
    s.outstanding_amount = 0;
  },
  'fraction': (s,c) => {
    cases.mixed(s,c);
    s.items[0].qty = 0.5;
    s.items[0].net_amount = 25;
    s.net_total = 45;
    s.taxes[0].tax_amount = s.total_taxes_and_charges = 6.15;
    s.grand_total = s.outstanding_amount = 51.15;
  },
  'fxadvance': (s,c) => {
    cases.usd(s,c);
    c.convertBaseAdvances = true;
    s.advances = [{allocated_amount:18, exchange_gain_loss:0}];
    s.total_advance = 18;
    s.outstanding_amount = 110.52;
  },
  'usd': (s,c) => {
    s.currency = 'USD';
    c.companyCurrency = 'EUR';
    s.party_account_currency = 'EUR';
    s.conversion_rate = 0.9;
    s.base_net_total = 108;
    s.base_total_taxes_and_charges = 20.52;
    s.base_grand_total = s.outstanding_amount = 128.52;
    c.payment.meansCode = '30';
  }
};

export function example(name) {
  if (!Object.hasOwn(cases,name)) throw Error('Choose basic, mixed, advance, credit, fraction, usd or fxadvance.');
  const {sales,settings} = structuredClone(seed);
  cases[name](sales.data,settings);
  return {sales,settings};
}
