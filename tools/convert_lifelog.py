"""把 LifeLogger 匯出的 LifeLog_current.json 轉成記帳本的備份檔格式。

用法: python tools/convert_lifelog.py <LifeLog_current.json> <LifeLog_Backup.json 或 -> <輸出.json>
只轉 finance（花費）紀錄；飲食、睡眠、體重、運動紀錄不在記帳本的範圍內。
同一筆紀錄每次轉出的 id 都一樣，重複匯入不會變成兩筆。
"""
import json, sys, uuid
from datetime import datetime, timezone

NS = uuid.UUID('6f1c2a7e-3b0d-4a55-9c1e-2d6a8f0b9e11')
ICONS = {
    '餐飲': '🍱', '食物': '🍙', '貓': '🐱', '咖啡': '☕', '購物': '🛍️', '植物': '🪴', '網路費': '🌐',
    'Daphne': '💝', '娛樂': '🎮', '健身': '🏋️', '魚': '🐟', '水電': '💡', '交通': '🚌',
    '人生訂閱費': '📺', '帳單': '🧾', '禮物': '🎁', '機車分期': '🛵', 'House': '🏠', '醫療': '💊',
}

def cat_id(tag):
    return 'll-' + uuid.uuid5(NS, 'tag:' + tag).hex[:10]

def cat_name(tag):
    return f'舊分類 {tag[4:]}' if tag.startswith('type') else tag

def main(cur_path, old_path, out_path):
    cur = json.load(open(cur_path, encoding='utf-8'))
    logs = [l for l in cur['logs'] if l.get('category') == 'finance']
    seen = {l['id'] for l in logs}
    if old_path != '-':   # 舊備份裡如果有新檔沒有的紀錄，也一起補回來
        old = json.load(open(old_path, encoding='utf-8'))
        extra = [l for l in old['logs'] if l.get('category') == 'finance' and l['id'] not in seen]
        print('舊備份額外補回', len(extra), '筆')
        logs += extra

    tag_order = next((s['value'] for s in cur['settings'] if s['key'] == 'tags_finance'), [])
    tags = list(dict.fromkeys(tag_order + sorted({l.get('tag') or '其他' for l in logs})))
    categories = [{'id': cat_id(t), 'name': cat_name(t), 'icon': ICONS.get(t, '🏷️')} for t in tags]
    categories.append({'id': 'other-ex', 'name': '其他', 'icon': '📦'})

    txs = []
    for l in logs:
        amt = float(l.get('amount') or 0)
        if amt <= 0:
            continue
        ts = datetime.fromtimestamp(l['timestamp'] / 1000, tz=timezone.utc).isoformat().replace('+00:00', 'Z')
        txs.append({
            'id': str(uuid.uuid5(NS, f"log:{l['id']}")),
            'type': 'expense', 'amount': amt, 'category': cat_id(l.get('tag') or '其他'),
            'date': l['date'], 'note': l.get('note') or '', 'updated_at': ts, 'deleted': False,
        })

    out = {
        'app': 'jizhang', 'version': 1, 'transactions': txs,
        'settings': {
            'categories': {
                'expense': categories,
                'income': [
                    {'id': 'salary', 'name': '薪水', 'icon': '💰'}, {'id': 'bonus', 'name': '獎金', 'icon': '🎁'},
                    {'id': 'invest', 'name': '投資', 'icon': '📈'}, {'id': 'other-in', 'name': '其他', 'icon': '💵'},
                ],
            },
            'budgets': {'total': 0, 'byCategory': {}},
        },
    }
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False)
    print('轉出', len(txs), '筆花費，', len(categories), '個分類 →', out_path)

if __name__ == '__main__':
    main(*sys.argv[1:4])
