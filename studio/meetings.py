"""Calendar records use explicit deterministic contributions, never simulated speech."""

import datetime as dt
import json

from memory import comparisons, due, now, records, signals, ZONE


def cohort(growth, day, hours, length, offset=0):
    end = day - dt.timedelta(days=hours // 24 + offset * length)
    start = end - dt.timedelta(days=length)

    def inside(r):
        return str(start) <= r["day"] < str(end)

    sample = [r for r in growth.get("samples", []) if inside(r) and r["h"] == hours]
    count = sum(r["n"] for r in sample)
    posts = (
        sum(r["n"] for r in growth.get("posts", []) if inside(r)) if growth else None
    )
    return dict(
        start=str(start),
        end=str(end - dt.timedelta(days=1)),
        valid=count if growth else None,
        posts=posts,
        views=sum(r["views"] or 0 for r in sample) if count else None,
        actions=sum(r["actions"] or 0 for r in sample) if count else None,
    )


def generate(db, slot, instant):
    date, kind = slot.split("/")
    ref = instant.astimezone(dt.timezone.utc).date()
    length = {"daily": 1, "weekly": 7, "monthly": 30}[kind]
    s = signals(db)

    def data(name):
        row = s.get(name, {})
        return row.get("data") or {} if not row.get("error") else {}

    def show(value):
        return "н/д" if value is None else str(value)

    lab = data("growth")
    health = lab.get("health", {})
    gh = data("github")

    def during(stamp, offset=0):
        end = ref - dt.timedelta(days=length * offset)
        return str(end - dt.timedelta(days=length)) <= stamp[:10] < str(end)

    changes = [
        sum(during(p["mergedAt"], i) for p in gh["merged"]) if gh else None
        for i in (0, 1)
    ]
    runs = [r for r in gh.get("runs", []) if during(r["createdAt"])]
    failed = [
        r["databaseId"]
        for r in runs
        if r["conclusion"] in ("failure", "timed_out", "action_required")
    ]
    events = [e for e in records(db, "event") if during(e["at"])]
    current, prior = [cohort(lab, ref, 72, length, i) for i in (0, 1)]
    comparable = all(c["valid"] and c["posts"] == c["valid"] for c in (current, prior))
    delta = current["views"] - prior["views"] if comparable else None
    pairs = ", ".join(show(t["pairs"]) + "/12" for t in lab.get("trials", [])) or "н/д"
    usage = [u for u in lab.get("usage", []) if during(u["day"])]
    capacity = sum(u["reserved"] for u in usage) if lab else None
    local = [u for u in data("usage") if during(u["start"])]
    tokens = (
        sum(u["input_tokens"] + u["output_tokens"] for u in local) if local else None
    )
    quota = data("windows").get("secondary", {}).get("usedPercent")
    releases = comparisons(db)
    inbox = {r["id"]: r for r in records(db, "inbox")}
    owner = [i["decision"] for i in inbox.values() if i["status"] == "open"]
    pending = [
        r
        for r in releases
        if r["assessment"] == "Incomplete" and r["followup"] <= str(ref)
    ]
    failures = [k for k, v in s.items() if v["error"]]
    pending_issues = {r["id"]: r for r in records(db, "issue")}
    risks = [r["problem"] for r in pending_issues.values() if r["status"] == "open"]
    outcomes = [r["outcome"] for r in records(db, "decision") if during(r["at"])]
    lines = [
        f'Зміни за {length} дн. до {ref} UTC. Злиті PR — {show(changes[0])}, попередній період — {show(changes[1])}. Відкриті — {show(len(gh["pr"]) if gh else None)}. Останнє розгортання Worker — {show(data("worker").get("latest"))}.',
        "Продукт. "
        + (
            "Потрібні дані для порівняння релізів."
            if pending
            else "Оцінки впливу див. у Product analytics."
        )
        + " Дохід і платна конверсія без повних даних не підтверджені.",
        f'CTO. Черга Threads — {show(health.get("upcoming"))}. Збої або неоднозначні відправки — {show(health.get("exceptions"))}. Пауза — {show(health.get("paused"))}.',
        "Дизайн. Візуальні схвалення за період — "
        + str(
            sum(e["stage"] == "design" and e["outcome"] == "APPROVED" for e in events)
        )
        + ". Потрібна перевірка кожної нової версії.",
        f'QA. Перевірено запусків CI — {len(runs)} з останніх 50. Невдалі — {failed or "не виявлено у вибірці" if gh else "н/д"}. Дані TestFlight про збої — {show(data("betaCrashes").get("count"))}.',
        f'Зростання. Через 72 год за {current["start"]} — {current["end"]} маємо {show(current["views"])} переглядів і {show(current["actions"])} дій проти {show(prior["views"])} та {show(prior["actions"])}. Пари — {pairs}.',
        f'Перевірка даних. Придатні дописи — {show(current["valid"])}/{show(current["posts"])}. Різниця переглядів — {show(delta)}. Звідси не можна визначити кількість завантажень.',
        f"Ресурси. Використано {show(quota)}% другого ліміту Codex. Додаткові регулярні витрати — $0. Планових викликів моделей немає.",
        f"Зареєстровано токенів у локальних сесіях — {show(tokens)}. Резерв Lab за період — {show(capacity)} Neurons.",
        "Ризики — " + (" • ".join(risks) or "відкритих записів немає."),
        "Перевірка попередніх рішень — "
        + (" • ".join(outcomes[-3:]) or "нових результатів немає."),
        "Що покращилось. "
        + (
            f"Перегляди за 72 год зросли на {delta}."
            if delta and delta > 0
            else "Доказів поліпшення охоплення недостатньо."
        ),
        "Що не вдалося. Недоступні джерела — "
        + (", ".join(failures) or "не виявлено")
        + ".",
        "Висновок. "
        + (
            "Охоплення знизилось. Перевірити склад публікацій."
            if delta and delta < 0
            else "Повноту вибірки слід перевіряти до зміни стратегії."
        ),
        "Припинити робити висновки про продажі з переглядів. Почати з перевірки пропусків. Продовжити парні експерименти.",
        "Пріоритети до наступного огляду",
        "1. QA — "
        + (
            "класифікувати невдалі запуски."
            if failed
            else "перевірити покриття відкритих змін."
        ),
        "2. Growth — "
        + (
            "розібрати винятки публікації."
            if health.get("exceptions")
            else "звірити зрілі пари та запас публікацій."
        ),
        "3. Аналітика — перевірити повноту даних Apple та цілі релізів.",
        "Рішення CEO — " + (" • ".join(owner) or "відкритих запитів немає."),
    ]
    if kind == "monthly":
        lines.append(
            "Бізнес. Зіставлення з цілями — "
            + (
                " ".join(
                    f'{r["id"]} {r["days"]} дн. {show(r["after"])} / {r["goal"]}'
                    for r in releases
                )
                or "немає зафіксованих цілей."
            )
        )
    return dict(
        id=slot,
        date=date,
        title={
            "daily": "Операційний огляд",
            "weekly": "Тижневий звіт",
            "monthly": "Бізнес-огляд",
        }[kind],
        source="Детермінований аналіз за напрямами • без виклику агентів",
        report="\n\n".join(lines),
        observations={k: v["at"] for k, v in s.items()},
        delayed=date != str(instant.astimezone(ZONE).date()),
    )


def run_due(db, instant):
    for slot in due(db, instant):
        body = generate(db, slot, instant)
        db.execute(
            "INSERT OR IGNORE INTO meetings VALUES(?,?,?)",
            (slot, now(), json.dumps(body)),
        )
    db.execute("DELETE FROM meetings WHERE date(at)<date('now','-730 days')")
