"""Evidence-backed patterns across completed, timed transfers."""
from bisect import bisect_right
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation


FAN_WINDOW = timedelta(hours=1)
PASS_WINDOW = timedelta(minutes=30)
SCATTER_WINDOW = timedelta(hours=1)
MIN_PEERS = 3
MAX_FAN_SOURCES = 20
MIN_PASS_RATIO = Decimal('0.90')


def timed_transfers(edges):
    grouped = defaultdict(list)
    for edge in edges:
        if edge['type'] != 'TRANSACTED_WITH' or edge['source'] == edge['target']:
            continue
        attrs = edge['attrs']
        currency = attrs.get('payment_currency')
        basis = attrs.get('time_basis')
        if (not currency or currency != attrs.get('receiving_currency') or basis in (None, 'date_only')
                or attrs.get('payment_status', 'completed') != 'completed' or not attrs.get('transaction_id')):
            continue
        try:
            instant = datetime.fromisoformat(attrs['event_time'])
            paid = Decimal(attrs['amount_paid'])
            received = Decimal(attrs.get('amount_received', attrs['amount_paid']))
        except (ValueError, KeyError, TypeError, InvalidOperation):
            continue
        if instant.tzinfo is None or not all(value.is_finite() and value > 0 for value in (paid, received)):
            continue
        grouped[currency, basis, tuple(sorted(edge.get('case_ids', ())))].append(
            (instant.astimezone(timezone.utc), edge, paid, received))
    return grouped


def largest_fan(rows, peer):
    window = Counter()
    start = best_start = best_end = best_count = 0
    for end, (instant, edge, _, _) in enumerate(rows):
        window[edge[peer]] += 1
        while instant - rows[start][0] > FAN_WINDOW:
            old = rows[start][1][peer]
            window[old] -= 1
            if window[old] == 0:
                del window[old]
            start += 1
        if len(window) > best_count:
            best_count = len(window)
            best_start, best_end = start, end + 1
    return rows[best_start:best_end] if best_count >= MIN_PEERS else []


def recombined_branches(branches):
    recent = []
    for account, pair in sorted(branches, key=lambda item: item[1][0][0]):
        other = next(((previous, branch) for previous, branch in recent if previous != account), None)
        if other and pair[1][0] - other[1][0][0] <= SCATTER_WINDOW:
            return (*other[1], *pair)
        recent = [(account, pair), *(item for item in recent if item[0] != account)][:2]
    return ()


def transfer_patterns(edges, limit=50, pair_budget=20_000):
    patterns = []
    scanned = 0
    truncated = False

    def add(kind, rows, description):
        nonlocal truncated
        if len(patterns) >= limit:
            truncated = True
            return
        ordered = sorted(rows, key=lambda row: (row[0], row[1]['attrs']['transaction_id']))
        patterns.append((kind, [row[1] for row in ordered], description))

    for _, rows in sorted(timed_transfers(edges).items()):
        incoming, outgoing = defaultdict(list), defaultdict(list)
        for row in sorted(rows, key=lambda row: (row[0], row[1]['attrs']['transaction_id'])):
            incoming[row[1]['target']].append(row)
            outgoing[row[1]['source']].append(row)
        for kind, groups, peer in (('fan_in', incoming, 'source'), ('fan_out', outgoing, 'target')):
            for _, account_rows in sorted(groups.items()):
                if burst := largest_fan(account_rows, peer):
                    by_peer = {}
                    for record in burst:
                        by_peer.setdefault(record[1][peer], record)
                    count = len(by_peer)
                    sources = list(by_peer.values())[:MAX_FAN_SOURCES]
                    direction = 'received from' if kind == 'fan_in' else 'paid'
                    note = f' Showing {len(sources)} supporting rows.' if count > len(sources) else ''
                    add(kind, sources, f'One account {direction} {count} distinct counterparties within 60 minutes.{note}')

        routes = defaultdict(list)
        for account in sorted(incoming.keys() & outgoing.keys()):
            account_out = outgoing[account]
            times = [row[0] for row in account_out]
            best = None
            for inbound in incoming[account]:
                first = bisect_right(times, inbound[0])
                last = bisect_right(times, inbound[0] + PASS_WINDOW)
                for index in range(first, last):
                    if scanned >= pair_budget:
                        truncated = True
                        break
                    scanned += 1
                    outbound = account_out[index]
                    sender = inbound[1]['source']
                    recipient = outbound[1]['target']
                    ratio = outbound[2] / inbound[3]
                    if recipient == sender or not MIN_PASS_RATIO <= ratio <= 1:
                        continue
                    pair = (inbound, outbound)
                    if best is None or outbound[0] - inbound[0] < best[1][0] - best[0][0]:
                        best = pair
                    routes[sender, recipient].append((account, pair))
                if scanned >= pair_budget:
                    truncated = True
                    break
            if best:
                elapsed = int((best[1][0] - best[0][0]).total_seconds())
                add('rapid_pass_through', best,
                    f'An account sent 90–100% of a comparable incoming amount to a different account after {elapsed} seconds.')
            if scanned >= pair_budget:
                break

        for alternatives in routes.values():
            if branches := recombined_branches(alternatives):
                add('scatter_gather', branches,
                    'Transfers from one account went through two intermediaries and reached a common account within 60 minutes.')
        if truncated:
            break
    return patterns, truncated
