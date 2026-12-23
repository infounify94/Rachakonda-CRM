package com.rachakonda.crm;

// One explicitly requested outgoing call. No personal call history is retained.
// Talk duration comes strictly from Android CallLog.Calls.DURATION (excludes ringing).
final class Attempt {
    final String token, number;
    final long opened;
    long offHook, idle;
    boolean ambiguous;
    Attempt(String token, String number, long opened) {
        this.token = token;
        this.number = number;
        this.opened = opened;
    }

    void observe(int state, long now) {
        if (state == 1) ambiguous = true; // incoming call interrupted
        if (state == 2 && offHook == 0) offHook = now;
        if (state == 2 && idle != 0) ambiguous = true;
        if (state == 0 && offHook != 0 && idle == 0) idle = now;
    }

    long matchingEnd(long start, long seconds, long now) {
        if (ambiguous || idle < offHook || offHook == 0 || idle > now ||
            Math.abs(start - offHook) > 10000 || start + seconds * 1000L > idle + 1000) return 0;
        return idle;
    }

    // Ringing/setup time = total call window minus truly connected CallLog.DURATION.
    long ringingSeconds(long start, long talkSeconds, long end) {
        if (end <= 0 || end < start || talkSeconds < 0) return 0;
        long elapsedSeconds = Math.max(0L, (end - start) / 1000L);
        return Math.max(0L, elapsedSeconds - talkSeconds);
    }

    boolean accepts(long start, long seconds, long now) {
        return !ambiguous && start >= opened - 999 && start <= opened + 120000 &&
            seconds >= 0 && seconds <= 14400 && start + seconds * 1000L <= now + 1000 &&
            now - opened <= 14700000 && start <= now;
    }
}
