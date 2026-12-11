"""Remap copied graph identities, including historical-only nodes and nested references."""
import uuid


def remap_references(value, ids, paper_ids=None, key=None):
    if isinstance(value, dict):
        return {k: remap_references(v, ids, paper_ids, k) for k, v in value.items()}
    if isinstance(value, list):
        return [remap_references(v, ids, paper_ids, key) for v in value]
    if key == 'paper_id' and isinstance(value, int):
        return (paper_ids or {}).get(value, value)
    if isinstance(value, str):
        return ids.get(value, value)
    return value


def snapshot_id_map(snapshots, ids):
    for snapshot in snapshots:
        for kind in ('nodes', 'edges'):
            for item in (snapshot.snapshot_data or {}).get(kind, []):
                if item.get('id') not in ids:
                    ids[item['id']] = f'{kind[:-1]}-{uuid.uuid4().hex}'
    return ids
