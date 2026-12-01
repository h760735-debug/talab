#!/usr/bin/env python3
"""Сколько минут работы прошло: 158 мин до паузы + время с 2026-11-30 23:51:53 UTC (пауза из-за лимита вычтена)."""
import datetime as d
n = d.datetime.now(d.timezone.utc); b = d.datetime(2026, 11, 30, 23, 51, 53, tzinfo=d.timezone.utc)
WAIT = 15.5   # ожидание ответа помощника (приёмка 2) 00:21:24–00:36:54 UTC — не входит во время работы
print(round(158 + (n - b).total_seconds() / 60 - WAIT))
