"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, GraduationCap } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";

interface PublicCourse {
  id: string;
  code: string;
  name: string;
}

export default function PublicEnquiryPage() {
  const [courses, setCourses] = useState<PublicCourse[]>([]);
  const [form, setForm] = useState({
    studentName: "",
    guardianName: "",
    contactPersonType: "STUDENT",
    primaryPhone: "",
    guardianPhone: "",
    email: "",
    courseCode: "NEET",
    examYear: "2027",
    learningMode: "OFFLINE",
    city: "",
    preferredLanguage: "Telugu",
    allowCall: true,
    allowWhatsapp: false,
    allowEmail: false,
    privacyAccepted: false,
    notes: "",
    websiteHp: "",
  });

  const [utms, setUtms] = useState({ utmSource: "", utmMedium: "", utmCampaign: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [referenceCode, setReferenceCode] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setUtms({
      utmSource: params.get("utm_source") ?? "",
      utmMedium: params.get("utm_medium") ?? "",
      utmCampaign: params.get("utm_campaign") ?? "",
    });
    apiFetch<{ courses: PublicCourse[] }>("/api/v1/public/courses")
      .then((res) => setCourses(res.courses))
      .catch(() => null);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ referenceCode: string }>("/api/v1/public/enquiries", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          examYear: form.examYear ? Number(form.examYear) : null,
          ...utms,
        }),
      });
      setReferenceCode(res.referenceCode);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not submit enquiry");
    } finally {
      setSubmitting(false);
    }
  };

  if (referenceCode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold text-slate-900">Enquiry Submitted</h1>
          <p className="mt-2 text-sm text-slate-600">
            Thank you. Our academic counsellor will connect with you based on your communication preferences.
          </p>
          <div className="mono-code mt-4 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800">
            Reference ID: {referenceCode}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] px-4 py-10">
      <div className="mx-auto max-w-2xl rounded-xl border border-[var(--border-default)] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-primary)]">
            <GraduationCap className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-semibold text-slate-900">
            Student Course & Counselling Enquiry
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Request details for NEET, EAPCET/EAMCET, JEE, or ECET coaching programmes.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Bot honeypot */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={form.websiteHp}
            onChange={(e) => setForm({ ...form, websiteHp: e.target.value })}
            className="hidden"
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Student Name *</label>
              <input
                required
                value={form.studentName}
                onChange={(e) => setForm({ ...form, studentName: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Parent / Guardian Name
              </label>
              <input
                value={form.guardianName}
                onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Primary Mobile Number *
              </label>
              <input
                required
                value={form.primaryPhone}
                onChange={(e) => setForm({ ...form, primaryPhone: e.target.value })}
                placeholder="10-digit mobile number"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Parent / Alternate Number
              </label>
              <input
                value={form.guardianPhone}
                onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                placeholder="Optional"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Programme</label>
              <select
                value={form.courseCode}
                onChange={(e) => setForm({ ...form, courseCode: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
              >
                {courses.length > 0 ? (
                  courses.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="NEET">NEET</option>
                    <option value="EAPCET">EAPCET / EAMCET</option>
                    <option value="JEE">JEE</option>
                    <option value="ECET">ECET</option>
                  </>
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Preferred Language</label>
              <select
                value={form.preferredLanguage}
                onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm"
              >
                <option value="Telugu">Telugu</option>
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">City</label>
              <input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Hyderabad"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <div className="font-semibold text-slate-900">Communication Preferences</div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowCall}
                onChange={(e) => setForm({ ...form, allowCall: e.target.checked })}
              />
              Allow phone callback regarding this enquiry
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowWhatsapp}
                onChange={(e) => setForm({ ...form, allowWhatsapp: e.target.checked })}
              />
              Allow course brochure & updates via WhatsApp (when available)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowEmail}
                onChange={(e) => setForm({ ...form, allowEmail: e.target.checked })}
              />
              Allow updates via Email
            </label>
            <label className="flex items-center gap-2 border-t border-slate-200 pt-2 font-medium text-slate-900">
              <input
                type="checkbox"
                required
                checked={form.privacyAccepted}
                onChange={(e) => setForm({ ...form, privacyAccepted: e.target.checked })}
              />
              I consent to Rachakonda CRM storing this enquiry for admissions counselling. *
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="h-10 w-full rounded-lg bg-[var(--brand-primary)] text-sm font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {submitting ? "Submitting..." : "Submit Enquiry"}
          </button>
        </form>
      </div>
    </div>
  );
}
