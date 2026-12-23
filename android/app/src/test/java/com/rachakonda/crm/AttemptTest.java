package com.rachakonda.crm;
import org.junit.Test;
import static org.junit.Assert.*;
public class AttemptTest {
    final Attempt a = new Attempt("test","0000000000",100000);
    @Test public void excludesRingingFromDuration() {
        a.observe(2,101000); a.observe(0,141000);
        assertTrue(a.accepts(101000,25,145000));
        assertEquals(141000,a.matchingEnd(101000,25,145000));
        // 40s total elapsed - 25s talk = 15s ringing excluded from talk time
        assertEquals(15,a.ringingSeconds(101000,25,141000));
    }
    @Test public void refusesOldOrFutureRows() {
        assertFalse(a.accepts(90000,0,140000));
        assertFalse(a.accepts(100000,100,140000));
        assertFalse(a.accepts(230000,0,240000));
    }
    @Test public void noInventedEndTimeOrRinging() {
        assertEquals(0,a.matchingEnd(100000,15,150000));
        assertEquals(0,a.ringingSeconds(100000,15,0));
        a.observe(2,100000); a.observe(0,102000);
        assertEquals(0,a.matchingEnd(100000,15,150000));
    }
    @Test public void excludesOtherCalls() {
        a.observe(1,101000);
        assertFalse(a.accepts(100000,10,140000));
    }
}
