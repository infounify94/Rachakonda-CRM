/**
 * Unified Notification Service for Rachakonda Admissions CRM:
 * - Email: Resend (primary, 100/day) -> Brevo (fallback, 300/day) = 400 free emails/day
 * - WhatsApp: Click-to-WhatsApp (`wa.me`) link generator now + clean provider stub for future Meta WhatsApp Cloud API.
 */

const FROM_EMAIL =
  process.env.CRM_FROM_EMAIL || "Rachakonda Admissions <admissions@rachakondasolutions.com>";
const HELPDESK_PHONE = process.env.CRM_HELPDESK_PHONE || "+91 9640333313";
const PAYMENT_UPI_ID = process.env.CRM_PAYMENT_UPI_ID || "";
const PAYMENT_PAYEE_NAME = process.env.CRM_PAYMENT_PAYEE_NAME || "Rachakonda Solutions";
const PAYMENT_QR_URL = process.env.CRM_PAYMENT_QR_URL || "";

function escapeHtml(str: string): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export async function sendEmailViaAvailableProvider({
  to,
  subject,
  html,
  text,
  replyTo = "admissions@rachakondasolutions.com",
}: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}): Promise<{ success: boolean; provider?: "resend" | "brevo"; status?: number | string; messageId?: string; reason?: string }> {
  const recipient = String(to || "").trim();
  if (!recipient || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient)) {
    return { success: false, reason: "Invalid email address" };
  }

  let failure: {provider?: "resend"|"brevo";status:number|string} = {status:"unconfigured"};
  // 1. Primary: Resend
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: FROM_EMAIL,
          to: [recipient],
          subject,
          html, text,
          reply_to: replyTo,
        }),
        signal: AbortSignal.timeout(6000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.id) {
        return { success: true, provider: "resend", status: res.status, messageId: data.id };
      }
      failure = {provider:"resend",status:res.status};
    } catch {
      failure = {provider:"resend",status:"network_or_timeout"};
    }
  }

  // 2. Automatic Fallback: Brevo
  const brevoKey = process.env.BREVO_API_KEY;
  if (brevoKey) {
    try {
      const senderMatch = FROM_EMAIL.match(/^(.*?)\s*<(.+?)>$/);
      const senderName = senderMatch ? senderMatch[1].trim() : "Rachakonda Admissions";
      const senderEmail = senderMatch ? senderMatch[2].trim() : FROM_EMAIL;
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          replyTo: { email: replyTo, name: senderName },
          to: [{ email: recipient }],
          subject,
          htmlContent: html, textContent: text,
        }),
        signal: AbortSignal.timeout(6000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.messageId) {
        return { success: true, provider: "brevo", status: res.status, messageId: data.messageId };
      }
      failure = {provider:"brevo",status:res.status};
    } catch {
      failure = {provider:"brevo",status:"network_or_timeout"};
    }
  }

  return { success: false, ...failure, reason: "No configured email provider succeeded" };
}

export function buildAdmissionEmailHtml(params: {
  studentName: string;
  applicationNo: string;
  course: string;
  coachingType: string;
  committedFeeInr: number;
}) {
  const isPaid = params.coachingType === "PAID";
  const upiBlock = PAYMENT_UPI_ID
    ? `<div style="margin:20px 0;padding:16px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;">
         <div style="font-weight:700;color:#1e3a8a;font-size:14px;margin-bottom:6px;">Registration Fee Payment (&#8377;2,500)</div>
         <div style="font-size:13px;color:#1e293b;">UPI ID: <strong>${escapeHtml(PAYMENT_UPI_ID)}</strong> (${escapeHtml(PAYMENT_PAYEE_NAME)})</div>
         ${PAYMENT_QR_URL.startsWith("https://") ? `<div style="margin-top:12px;"><img src="${escapeHtml(PAYMENT_QR_URL)}" alt="Payment QR Code" width="180" style="max-width:100%;border-radius:8px;border:1px solid #cbd5e1;" /></div>` : ""}
         <div style="font-size:12px;color:#475569;margin-top:8px;">After paying &#8377;2,500, please reply with your payment screenshot / UTR number.</div>
       </div>`
    : `<div style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:13px;color:#334155;">
         Our admissions desk will share the official payment QR / fee confirmation details with you shortly on WhatsApp or call <strong>${escapeHtml(HELPDESK_PHONE)}</strong>.
       </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;overflow-wrap:anywhere;padding:10px;background:#f1f5f9;font-family:Arial,sans-serif;color:#1e293b;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #cbd5e1;">
    <div style="background:#0f172a;padding:24px 28px;color:#fff;border-bottom:4px solid #f59e0b;">
      <div style="font-size:20px;font-weight:800;">Rachakonda <span style="color:#f59e0b;">Solutions</span></div>
      <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#94a3b8;margin-top:4px;">Admissions &amp; Coaching Desk</div>
    </div>
    <div style="padding:16px;">
      <h2 style="margin:0 0 10px 0;font-size:20px;color:#0f172a;">Application Received — ${escapeHtml(params.applicationNo)}</h2>
      <p style="font-size:14px;line-height:1.6;color:#475569;">Dear <strong>${escapeHtml(params.studentName)}</strong>, thank you for confirming your interest with Rachakonda Solutions! Your coaching application details are below:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
        <tr style="background:#f8fafc;"><td style="padding:10px;border:1px solid #e2e8f0;font-weight:bold;">Application No</td><td style="padding:10px;border:1px solid #e2e8f0;font-family:monospace;">${escapeHtml(params.applicationNo)}</td></tr>
        <tr><td style="padding:10px;border:1px solid #e2e8f0;font-weight:bold;">Course</td><td style="padding:10px;border:1px solid #e2e8f0;">${escapeHtml(params.course)}</td></tr>
        <tr style="background:#f8fafc;"><td style="padding:10px;border:1px solid #e2e8f0;font-weight:bold;">Coaching Type</td><td style="padding:10px;border:1px solid #e2e8f0;">${isPaid ? "Paid Coaching" : "Free Coaching"}</td></tr>
        ${isPaid ? `<tr><td style="padding:10px;border:1px solid #e2e8f0;font-weight:bold;">Committed Tuition Fee</td><td style="padding:10px;border:1px solid #e2e8f0;">&#8377;${params.committedFeeInr.toLocaleString("en-IN")}</td></tr>` : ""}
      </table>
      ${upiBlock}
      <p style="font-size:13px;color:#475569;margin-top:20px;">For assistance, call or WhatsApp <strong>${escapeHtml(HELPDESK_PHONE)}</strong>.<br/>Warm regards,<br/><strong>Rachakonda Solutions Admissions Team</strong></p>
    </div>
  </div>
</body>
</html>`;
}

export async function sendAdmissionApplicationEmail(params: {
  to?: string | null;
  studentName: string;
  applicationNo: string;
  course: string;
  coachingType: string;
  committedFeeInr: number;
}) {
  if (!params.to) return { success: false, reason: "No student email" };
  return sendEmailViaAvailableProvider({
    to: params.to,
    subject: `Application Received: ${params.applicationNo} (${params.course}) - Rachakonda Solutions`,
    html: buildAdmissionEmailHtml(params),
    text: [
      "Rachakonda Solutions Admissions",
      "Dear " + params.studentName + ", we received application " + params.applicationNo + ".",
      params.course + " - " + params.coachingType,
      params.coachingType === "PAID" ? "Tuition commitment INR " + params.committedFeeInr : "",
      PAYMENT_UPI_ID ? "Registration INR 2,500 via UPI " + PAYMENT_UPI_ID + " (" + PAYMENT_PAYEE_NAME + "). Reply with your receipt or UTR." : "Our admissions desk will share payment details.",
      "Helpdesk " + HELPDESK_PHONE,
    ].filter(Boolean).join("\n"),
  });
}

/**
 * Future-ready WhatsApp Business API adapter stub.
 * Today, use `wa.me` click-to-chat links on the UI. Once Meta WhatsApp Cloud API
 * is onboarded, wire WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN here.
 */
export async function sendWhatsAppMessagePlaceholder(_params: {
  toE164: string;
  templateName: string;
  variables: string[];
}): Promise<{ sent: boolean; reason: string }> {
  return { sent: false, reason: "WhatsApp Business API not yet enabled (use wa.me link in UI)" };
}
