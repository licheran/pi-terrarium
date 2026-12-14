#!/usr/bin/env python3
"""Writes the Pi's temperature, CPU load and start time to a file the website reads.

Uses only Python's standard library. readings.service keeps it running.
"""

import json
import os
import sys
import time
from datetime import datetime, timezone

INTERVAL_S = 5
TEMPERATURE = "/sys/class/thermal/thermal_zone0/temp"


def read_temperature():
    with open(TEMPERATURE) as f:
        return int(f.read()) / 1000  # the file holds thousandths of a degree


def read_cpu():
    """Returns the CPU's busy time and total time since boot, and when it booted."""
    with open("/proc/stat") as f:
        rows = {name: values for name, *values in map(str.split, f)}
    # The first eight columns add up to all CPU time. Columns 3 and 4 are time spent idle.
    times = [int(v) for v in rows["cpu"][:8]]
    total = sum(times)
    return total - times[3] - times[4], total, int(rows["btime"][0])


def iso(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write(path, stats):
    # Swap in a finished file, so a visitor never downloads a half-written one.
    temporary = path + ".new"
    with open(temporary, "w") as f:
        json.dump(stats, f)
    os.replace(temporary, path)


def main(path):
    busy, total, _ = read_cpu()
    while True:
        time.sleep(INTERVAL_S)
        # Load is the share of time the CPU was busy since the last reading.
        last_busy, last_total = busy, total
        busy, total, booted_at = read_cpu()
        load = (busy - last_busy) / max(1, total - last_total)
        write(path, {
            "updatedAt": iso(time.time()),
            "bootedAt": iso(booted_at),
            "cpuTempC": round(read_temperature(), 1),
            "load": round(min(1, max(0, load)), 2),
        })


if __name__ == "__main__":
    main(sys.argv[1])
