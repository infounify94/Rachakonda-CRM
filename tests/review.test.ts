import {afterEach, expect, it, vi} from "vitest";
import {csvCell,istWeek} from "../src/lib/week";
import {normalizeDistrictKey,getDistrictMatchTerms} from "../src/lib/district-normalize";
import {buildAdmissionEmailHtml,sendAdmissionApplicationEmail} from "../src/server/modules/notifications";

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("switches weeks at Monday midnight IST across the year boundary",()=>{
  const monday=new Date("2027-01-03T18:30:00Z");
  expect(istWeek(0,monday).days[0]).toBe("2027-01-04");
  expect(istWeek(1,monday).until).toEqual(monday);
  expect(istWeek(0,new Date(+monday-1)).days[0]).toBe("2026-12-28");
});
it("quotes spreadsheet cells and neutralizes formulas",()=>{
  expect(csvCell('  =a"b')).toBe("\"'  =a\"\"b\"");
});
it("matches district aliases and groups blank districts",()=>{
  expect(getDistrictMatchTerms(" ranga_reddy ")).toContain("RANGAREDDY");
  expect(normalizeDistrictKey("  ")).toBe("(UNSPECIFIED)");
  expect(normalizeDistrictKey(" medchal ")).toBe("MEDCHAL MALKAJGIRI");
});
const form={studentName:"<img> &",course:"NEET",coachingType:"FREE",committedFeeInr:0,applicationNo:"RS-2026-TEST",to:"__qa_test@example.org"};
it("escapes applicant HTML",()=>{
  expect(buildAdmissionEmailHtml(form)).toContain("&lt;img&gt; &amp;");
});
it.each([429,503,0])("falls back on provider failure %i",async code=>{
  vi.stubEnv("RESEND_API_KEY","mock");vi.stubEnv("BREVO_API_KEY","mock");
  const send=vi.fn();
  if(code) send.mockResolvedValueOnce(Response.json({}, {status:code}));
  else send.mockRejectedValueOnce(new Error("timeout"));
  send.mockResolvedValueOnce(Response.json({messageId:"accepted"}));
  vi.stubGlobal("fetch",send);
  expect(await sendAdmissionApplicationEmail(form)).toMatchObject({provider:"brevo",success:true});
  expect(send.mock.calls[0][0]).toContain("resend.com");
  expect(JSON.parse(send.mock.calls[0][1].body).text).toContain(form.applicationNo);
  expect(JSON.parse(send.mock.calls[1][1].body).textContent).toContain(form.applicationNo);
});
it("skips missing addresses and handles both providers failing",async()=>{
  vi.stubEnv("RESEND_API_KEY","mock");vi.stubEnv("BREVO_API_KEY","mock");
  const send=vi.fn().mockRejectedValue(new Error("down"));
  vi.stubGlobal("fetch",send);
  await sendAdmissionApplicationEmail({...form,to:null});
  expect(send).not.toHaveBeenCalled();
  expect(await sendAdmissionApplicationEmail(form)).toMatchObject({provider:"brevo",success:false});
});
