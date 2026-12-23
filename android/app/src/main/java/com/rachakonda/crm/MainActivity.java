package com.rachakonda.crm;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.CallLog.Calls;
import android.provider.Settings;
import android.telephony.*;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.util.concurrent.*;
import org.json.JSONObject;

@SuppressWarnings("deprecation")
public final class MainActivity extends Activity {
    private static final Uri CRM = Uri.parse("https://crm.rachakondasolutions.com");
    private static final String LOG = Manifest.permission.READ_CALL_LOG;
    private static final String STATE = Manifest.permission.READ_PHONE_STATE;
    private static final String PREFS = "rscrm_prefs";
    private static final String KEY_CONSENTED = "call_log_consented_v2";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private String baseUserAgent;
    private TelephonyManager phone;
    private PhoneStateListener listener;
    private Attempt pending;
    private boolean resumed, allowTiming, launchPromptShown;
    private String waitingToken, waitingNumber;
    private ValueCallback<Uri[]> upload;

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && CRM.getAuthority().equals(uri.getEncodedAuthority());
    }
    private boolean dialer() {
        if (web.getUrl() == null) return false;
        Uri u = Uri.parse(web.getUrl());
        return trusted(u) && "/dialer".equals(u.getPath());
    }
    private void notice(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }
    private boolean granted(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    private boolean allCallPermsGranted() { return granted(LOG) && granted(STATE); }
    private boolean hasConsented() { return getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_CONSENTED, false); }
    private void saveConsent() { getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(KEY_CONSENTED, true).apply(); }

    private void syncUserAgent() {
        if (web == null || baseUserAgent == null) return;
        String permTag = allCallPermsGranted() ? "RachakondaAndroid/perms=ok" : "RachakondaAndroid/perms=missing";
        // Keep RachakondaAndroid/1 & /2 for backwards checks + vc=5 + live permission status
        web.getSettings().setUserAgentString(
            baseUserAgent + " RachakondaAndroid/1 RachakondaAndroid/2 RachakondaAndroid/vc=5 " + permTag
        );
    }

    private void openAppSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.fromParts("package", getPackageName(), null));
            startActivity(i);
        } catch (ActivityNotFoundException ex) {
            notice("Open Android Settings → Apps → Rachakonda CRM → Permissions.");
        }
    }

    private void showPermissionRequiredDialog(final String token, final String number, final boolean fromLaunch) {
        if (isFinishing()) return;
        boolean missingLog = !granted(LOG);
        boolean missingState = !granted(STATE);
        String missingDesc = (missingLog && missingState) ? "Call logs & Phone state"
            : missingLog ? "Call logs" : "Phone state";
        new AlertDialog.Builder(this)
            .setTitle("Call Permissions Required")
            .setMessage(
                "Missing: " + missingDesc + ".\n\n"
                + "Rachakonda CRM needs these permissions BEFORE calling so outgoing work call start time, end time, and connected talk duration (ringing excluded) are captured automatically.\n\n"
                + "No call audio or personal calls are read or uploaded.\n\n"
                + "Tip: If Android blocks Call logs (Android 13–15), tap Open Settings → ⋮ (top-right) → Allow restricted settings → Permissions → Allow."
            )
            .setCancelable(fromLaunch)
            .setPositiveButton("Allow Permissions", (d, i) -> {
                saveConsent();
                allowTiming = true;
                waitingToken = fromLaunch ? null : token;
                waitingNumber = fromLaunch ? null : number;
                requestPermissions(new String[]{LOG, STATE}, fromLaunch ? 2 : 1);
            })
            .setNeutralButton("Open Settings", (d, i) -> openAppSettings())
            .setNegativeButton(fromLaunch ? "Later" : "Cancel", (d, i) -> {
                if (!fromLaunch && token != null) emitFallback(token, "CANCELLED");
            })
            .show();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        phone = getSystemService(TelephonyManager.class);
        web = new WebView(this);
        web.setFitsSystemWindows(true);
        if (Build.VERSION.SDK_INT >= 35) web.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() |
                WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        baseUserAgent = s.getUserAgentString();
        syncUserAgent();
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            Uri u = Uri.parse(url);
            if (trusted(u) && "/api/v1/android/download".equals(u.getPath())) {
                downloadApkUpdate(u);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (view.getUrl() == null || !trusted(Uri.parse(view.getUrl()))) return false;
                if (upload != null) upload.onReceiveValue(null);
                upload = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, 2); }
                catch (ActivityNotFoundException ex) { upload = null; cb.onReceiveValue(null); }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!r.isForMainFrame()) return !trusted(u);
                if (trusted(u)) {
                    if ("/api/v1/android/download".equals(u.getPath())) {
                        downloadApkUpdate(u);
                        return true;
                    }
                    return false;
                }
                if (!r.hasGesture()) return true;
                if ("rscrm".equals(u.getScheme()) && "open-permissions".equals(u.getHost())) {
                    if (allCallPermsGranted()) {
                        notice("Call permissions are already allowed.");
                        syncUserAgent();
                    } else {
                        showPermissionRequiredDialog(null, null, true);
                    }
                } else if ("rscrm".equals(u.getScheme()) && "dial".equals(u.getHost()) && dialer()) {
                    String number = u.getQueryParameter("number"), token = u.getQueryParameter("token");
                    if (number != null && number.matches("(?:[+]91|91|0)?[6-9][0-9]{9}") &&
                        token != null && token.matches("[0-9a-f-]{36}")) beginStrictCall(token, number);
                } else if ("tel".equals(u.getScheme()) && u.getSchemeSpecificPart().matches("[+]?[0-9]{8,15}")) {
                    // Enforce permission check even on direct tel: links inside the app
                    if (!allCallPermsGranted()) {
                        showPermissionRequiredDialog(null, u.getSchemeSpecificPart(), true);
                    } else {
                        launch(null, u.getSchemeSpecificPart());
                    }
                } else if ("https".equals(u.getScheme()) && "wa.me".equals(u.getHost())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
                    catch (ActivityNotFoundException ex) { notice("WhatsApp link unavailable"); }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                clear();
                if (!trusted(Uri.parse(url))) { view.stopLoading(); return; }
                if (Uri.parse(url).getPath().endsWith("/login")) allowTiming = false;
            }
            @Override public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && !isFinishing()) new AlertDialog.Builder(MainActivity.this)
                    .setMessage("CRM is offline. Check your connection.")
                    .setPositiveButton("Retry", (d, i) -> web.loadUrl(CRM + "/")).show();
            }
        });
        web.loadUrl(CRM + "/");
        if (!allCallPermsGranted() && !launchPromptShown) {
            launchPromptShown = true;
            handler.postDelayed(() -> {
                if (!isFinishing() && !allCallPermsGranted()) showPermissionRequiredDialog(null, null, true);
            }, 900);
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == 2 && upload != null) {
            Uri doc = result == RESULT_OK && data != null ? data.getData() : null;
            upload.onReceiveValue(doc != null && "content".equals(doc.getScheme()) ? new Uri[]{doc} : null);
            upload = null;
        }
    }

    private void downloadApkUpdate(Uri u) {
        try {
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (dm == null) {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
                return;
            }
            DownloadManager.Request req = new DownloadManager.Request(u);
            String cookies = CookieManager.getInstance().getCookie(u.toString());
            if (cookies != null && !cookies.isEmpty()) {
                req.addRequestHeader("Cookie", cookies);
            }
            req.setMimeType("application/vnd.android.package-archive");
            req.setTitle("Rachakonda CRM Update");
            req.setDescription("Tap when finished to install the latest version");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Rachakonda-CRM-update.apk");
            dm.enqueue(req);
            notice("Downloading update… tap the notification when done to install.");
        } catch (RuntimeException ex) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
            catch (ActivityNotFoundException ignored) { notice("Unable to download update."); }
        }
    }

    // Strict company-device flow: permissions MUST be granted before dialing.
    private void beginStrictCall(String token, String number) {
        clear();
        if (hasConsented() && allCallPermsGranted()) {
            allowTiming = true;
            launch(token, number);
            return;
        }
        showPermissionRequiredDialog(token, number, false);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        syncUserAgent();
        if (code == 2) {
            if (allCallPermsGranted()) {
                notice("Call permissions granted — automatic timing is ready.");
            } else {
                notice("Please allow Call logs & Phone permissions in Settings to place work calls.");
            }
            return;
        }
        if (code != 1 || waitingToken == null) return;
        String token = waitingToken, number = waitingNumber;
        waitingToken = null;
        waitingNumber = null;
        if (!dialer()) return;
        if (!allCallPermsGranted()) {
            // Do NOT launch the dialer without permission — force permission first!
            notice("Permissions denied. Allow Call logs & Phone in Settings before calling.");
            emitFallback(token, "PERMISSION_DENIED");
            showPermissionRequiredDialog(token, number, true);
            return;
        }
        allowTiming = true;
        launch(token, number);
    }

    private void launch(String token, String number) {
        clear();
        if (token != null && allowTiming && granted(LOG)) {
            final Attempt a = new Attempt(token, number, System.currentTimeMillis());
            pending = a;
            if (phone != null && granted(STATE)) {
                listener = new PhoneStateListener() {
                    @Override public void onCallStateChanged(int state, String ignored) {
                        if (pending != a) return;
                        a.observe(state, System.currentTimeMillis());
                        if (a.idle != 0 || a.ambiguous) {
                            stopListener();
                            if (resumed) resolveSoon(a);
                        }
                    }
                };
                try { phone.listen(listener, PhoneStateListener.LISTEN_CALL_STATE); }
                catch (RuntimeException ex) { stopListener(); }
            }
            handler.postDelayed(() -> {
                if (pending == a && a.offHook == 0) finishFallback(a, "NO_MATCHING_LOG");
            }, 120000);
            handler.postDelayed(() -> { if (pending == a) finishFallback(a, "NO_MATCHING_LOG"); }, 14700000);
        } else if (token != null) {
            emitFallback(token, "PERMISSION_DENIED");
            return;
        }
        try { startActivity(new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null))); }
        catch (ActivityNotFoundException ex) {
            clear();
            if (token != null) emitFallback(token, "NO_MATCHING_LOG");
            notice("No phone app installed");
        }
    }

    private void stopListener() {
        if (listener != null) {
            try { phone.listen(listener, PhoneStateListener.LISTEN_NONE); } catch (RuntimeException ignored) {}
            listener = null;
        }
    }
    private void clear() { stopListener(); pending = null; handler.removeCallbacksAndMessages(null); }
    private void finishFallback(Attempt a, String reason) { clear(); emitFallback(a.token, reason); }
    private void emitFallback(String token, String reason) {
        if (!dialer()) return;
        try {
            JSONObject data = new JSONObject().put("type", "rscrm.call").put("token", token)
                .put("start", 0).put("seconds", 0).put("end", 0).put("ringing", 0)
                .put("fallbackReason", reason);
            web.postWebMessage(new WebMessage(data.toString()), CRM);
        } catch (org.json.JSONException ignored) {}
    }
    private void emit(String token, long start, long duration, long end, long ringing) {
        if (!dialer()) return;
        try {
            JSONObject data = new JSONObject().put("type", "rscrm.call").put("token", token)
                .put("start", start).put("seconds", duration).put("end", end)
                .put("ringing", ringing).put("fallbackReason", "");
            web.postWebMessage(new WebMessage(data.toString()), CRM);
        } catch (org.json.JSONException ignored) {}
    }
    private void resolveSoon(Attempt a) {
        handler.postDelayed(() -> resolve(a, 0), 750);
    }
    private void resolve(Attempt a, int retry) {
        if (!resumed || pending != a || (a.offHook != 0 && a.idle == 0 && !a.ambiguous)) return;
        if (!dialer() || !granted(LOG)) { finishFallback(a, "PERMISSION_DENIED"); return; }
        if (a.ambiguous) { finishFallback(a, "INTERRUPTED"); return; }
        if (retry == 1) notice("Reading call duration…");
        io.execute(() -> {
            long[] row = query(a);
            handler.post(() -> {
                if (pending != a || !resumed) return;
                // Wait up to ~6.5s total for OEM Android 13–15 phones to flush CallLog
                if (row == null && retry < 6) {
                    handler.postDelayed(() -> resolve(a, retry + 1), 1000);
                    return;
                }
                if (row == null || !a.accepts(row[0], row[1], System.currentTimeMillis())) {
                    finishFallback(a, "NO_MATCHING_LOG");
                    return;
                }
                long end = a.matchingEnd(row[0], row[1], System.currentTimeMillis());
                long ringing = a.ringingSeconds(row[0], row[1], end);
                clear();
                emit(a.token, row[0], row[1], end, ringing);
            });
        });
    }

    // Match outgoing call by stripping all non-digits and comparing last 10 digits.
    // Handles Indian dialer formats (+91 98765 43210, 098765-43210, etc.) and picks newest redial.
    private long[] query(Attempt a) {
        String numDigits = a.number.replaceAll("\\D", "");
        if (numDigits.length() < 10) return null;
        String local = numDigits.substring(numDigits.length() - 10);
        String where = Calls.TYPE + "=? AND " + Calls.DATE + ">=? AND " + Calls.DATE + "<=?";
        String[] args = {
            String.valueOf(Calls.OUTGOING_TYPE),
            String.valueOf(a.opened - 999),
            String.valueOf(a.opened + 120000),
        };
        try (Cursor c = getContentResolver().query(
                Calls.CONTENT_URI,
                new String[]{Calls.NUMBER, Calls.DATE, Calls.DURATION},
                where,
                args,
                Calls.DATE + " DESC"
        )) {
            if (c == null) return null;
            while (c.moveToNext()) {
                String rowNum = c.getString(0);
                if (rowNum == null || c.isNull(2)) continue;
                String rowDigits = rowNum.replaceAll("\\D", "");
                if (rowDigits.length() >= 10 && rowDigits.endsWith(local)) {
                    return new long[]{c.getLong(1), c.getLong(2)};
                }
            }
        } catch (RuntimeException ignored) {}
        return null;
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        syncUserAgent();
        if (pending != null) resolveSoon(pending);
    }
    @Override protected void onPause() {
        resumed = false;
        CookieManager.getInstance().flush();
        super.onPause();
    }
    @Override protected void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) { clear(); web.goBack(); } else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        clear(); io.shutdownNow(); web.destroy(); super.onDestroy();
    }
}
