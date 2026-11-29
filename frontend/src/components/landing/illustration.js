export const RECORDS = {
  transfers: { label: 'Transfer report', tag: 'WIRE', unit: 'row' },
  notes: { label: 'Case notes', tag: 'CASE', unit: 'line' },
  calls: { label: 'Call detail report', tag: 'CALL', unit: 'row' },
  history: { label: 'Prior case records', tag: 'FILE', unit: 'entry' },
  statement: { label: 'Bank statement', tag: 'BANK', unit: 'row' },
};

export const ILLUSTRATION = {
  person: {
    name: 'Ravi Menon', alias: 'R. Menon', type: 'Person',
    locator: `${RECORDS.notes.label} · line 4`,
    aliasLocator: `${RECORDS.transfers.label} · row 7`,
    excerpt: 'Ravi Menon is listed as a witness.',
  },
  account: {
    name: 'XX-7781', type: 'Account',
    locator: `${RECORDS.transfers.label} · page 2 · row 12`,
    excerpt: '₹4,80,000 transferred from XX-7781 to XX-2093 on 12 March.',
  },
};
