#!/usr/bin/env python3
"""Сколько минут работы прошло (паузы из-за лимита и ожидание помощников вычтены).
К началу паузы 01:31 UTC 01.12 отработано 223 мин; работа возобновлена 2026-12-01 04:51:55 UTC."""
import datetime as d
n = d.datetime.now(d.timezone.utc); b = d.datetime(2026, 12, 1, 4, 51, 55, tzinfo=d.timezone.utc)
WAIT4 = 16.0   # ожидание помощника (приёмка 4) 04:57:45–05:13:46 UTC
WAIT5 = 19.6   # ожидание помощника (приёмка 5) с 05:36:46 UTC
WAIT6 = 14.8   # ожидание помощника (приёмка 6) с 06:25:35 UTC
PAUSE3 = (d.datetime(2026, 12, 1, 10, 0, 46, tzinfo=d.timezone.utc) - d.datetime(2026, 12, 1, 6, 42, 0, tzinfo=d.timezone.utc)).total_seconds() / 60   # пауза из-за лимита/перезапуска 06:42–10:00:46 UTC
WAIT7 = 16.8   # ожидание помощника (приёмка 7) с 10:24:10 UTC
print(round(223 + (n - b).total_seconds() / 60 - WAIT4 - WAIT5 - WAIT6 - PAUSE3 - WAIT7))
