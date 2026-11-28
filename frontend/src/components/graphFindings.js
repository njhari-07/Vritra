const priority = { pending: 1, insufficient_evidence: 2, relevant: 3 };

export const findingMark = {
  pending: { color: '#ffbc67', symbol: '!', label: 'Finding pending review' },
  insufficient_evidence: { color: '#bca5ff', symbol: '?', label: 'More evidence needed' },
  relevant: { color: '#5be3bb', symbol: '✓', label: 'Relevant finding' },
};

export function findingStates(leads = []) {
  const states = new Map();
  for (const lead of leads) {
    const state = lead.review_state || 'pending';
    if (!priority[state]) continue;
    for (const id of [...lead.subject_ids, ...(lead.transaction_ids || [])]) {
      if (priority[state] > (priority[states.get(id)] || 0)) states.set(id, state);
    }
  }
  return states;
}
